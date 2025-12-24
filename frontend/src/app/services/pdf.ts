import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { saveAs } from 'file-saver';

export interface VoterRecord {
  sNo?: number;
  pageNo?: number;
  boxNo?: number;
  epicNo?: string;
  name?: string;
  relation?: string;
  relativeName?: string;
  houseNo?: string;
  age?: string;
  gender?: string;
  // Legacy mappings for UI compatibility if needed
  slNo?: number;
  idCardNo?: string;
  guardianName?: string;
}

@Injectable({
  providedIn: 'root'
})
export class PdfService {
  private apiUrl = 'http://localhost:3000/api/convert';

  constructor(private http: HttpClient) { }


  async processPdf(file: File, progressCallback: (message: string, percent: number) => void): Promise<VoterRecord[]> {
    try {
      progressCallback('Initializing PDF Renderer...', 5);

      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

      const allRecords: VoterRecord[] = [];
      const totalPages = pdf.numPages;

      for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
        progressCallback(`Processing Page ${pageNum} of ${totalPages}...`, Math.floor((pageNum / totalPages) * 100));

        const page = await pdf.getPage(pageNum);
        const scale = 4.0; // ~300 DPI for high accuracy
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Could not create canvas context');

        canvas.height = viewport.height;
        canvas.width = viewport.width;

        // Image Enhancement for OCR: Boost Contrast & Sharpness
        context.filter = 'contrast(1.6) brightness(1.05) grayscale(1)';

        await page.render({
          canvasContext: context,
          viewport,
          // @ts-ignore
          canvas: canvas
        }).promise;

        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);

        const cardImages: string[] = [];

        // V15.7.1: Fine-tuned card boundary calculation
        // Each card has a thick black border. We need to capture everything INSIDE the border.
        // The page has gaps between cards (the borders themselves).

        const pageWidth = canvas.width;
        const pageHeight = canvas.height;

        // Minimal page margins
        const leftMargin = pageWidth * 0.015;
        const rightMargin = pageWidth * 0.015;
        const topMargin = pageHeight * 0.035;
        const bottomMargin = pageHeight * 0.031;

        const usableWidth = pageWidth - leftMargin - rightMargin;
        const usableHeight = pageHeight - topMargin - bottomMargin;

        // Account for gaps between cards (the borders)
        const horizontalGap = pageWidth * 0.005; // Small gap between columns
        const verticalGap = pageHeight * 0.004;  // Small gap between rows

        // Calculate card dimensions
        const cardWidth = (usableWidth - (horizontalGap * 2)) / 3;
        const cardHeight = (usableHeight - (verticalGap * 9)) / 10;

        // Crop 30 boxes using calculated positions
        for (let row = 0; row < 10; row++) {
          for (let col = 0; col < 3; col++) {
            // Calculate card position including gaps
            const cropX = Math.floor(leftMargin + (col * (cardWidth + horizontalGap)));
            const cropY = Math.floor(topMargin + (row * (cardHeight + verticalGap)));
            const cropW = Math.floor(cardWidth);
            const cropH = Math.floor(cardHeight);

            if (cropW < 100 || cropH < 40) continue;

            const cropCanvas = document.createElement('canvas');
            cropCanvas.width = cropW;
            cropCanvas.height = cropH;
            const cropCtx = cropCanvas.getContext('2d');
            if (cropCtx) {
              cropCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
              cardImages.push(cropCanvas.toDataURL('image/png'));
            }
          }
        }

        progressCallback(`OCR Processing Page ${pageNum}...`, Math.floor((pageNum / totalPages) * 100));
        const pageRecords = await firstValueFrom(
          this.http.post<any[]>('http://localhost:3000/api/ocr-card-batch', {
            images: cardImages,
            pageNo: pageNum
          })
        );

        allRecords.push(...pageRecords);
      }

      progressCallback('Formatting final results...', 100);
      return allRecords.map(r => ({
        ...r,
        slNo: r.sNo,
        idCardNo: r.epicNo,
        guardianName: r.relativeName
      }));

    } catch (error) {
      console.error('Extraction Error:', error);
      throw new Error('Process failed. Please ensure the PDF is a valid voter roll.');
    }
  }

  private detectGridLines(img: ImageData) {
    const w = img.width;
    const h = img.height;
    const data = img.data;

    // Detect horizontal gaps (rows)
    const rowIntensity = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        sum += data[idx];
      }
      rowIntensity[y] = sum / w;
    }

    // Detect vertical gaps (cols)
    const colIntensity = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        sum += data[idx];
      }
      colIntensity[x] = sum / h;
    }

    // --- SMART GRID CALIBRATION (V15) ---
    // 1. Find the first row by looking for the FIRST horizontal gap in the top 25%
    const rows: number[] = [];
    const firstRowThreshold = 242;
    let actualStart = Math.floor(h * 0.08);
    for (let y = Math.floor(h * 0.04); y < h * 0.25; y++) {
      if (rowIntensity[y] > firstRowThreshold) {
        actualStart = y;
        break;
      }
    }
    const estRowH = (h - actualStart) / 10.4;
    for (let i = 0; i < 11; i++) rows.push(actualStart + (i * estRowH));

    // 2. Dynamic Column Detection
    const cols: number[] = [];
    const colSearchThresh = 240;
    let xc = 0;
    while (xc < w) {
      if (colIntensity[xc] > colSearchThresh) {
        let start = xc;
        while (xc < w && colIntensity[xc] > colSearchThresh) xc++;
        cols.push(Math.floor((start + xc) / 2));
        xc += Math.floor(w * 0.2);
      } else xc++;
      if (cols.length >= 4) break;
    }

    if (cols.length < 4) {
      return {
        cols: [0.035 * w, 0.352 * w, 0.672 * w, 0.982 * w],
        rows
      };
    }
    return { cols: cols.sort((a, b) => a - b), rows };
  }

  public generateExcelPublic(data: VoterRecord[], headers: any[]) {
    // We strictly use the backend for the final "Perfect" Excel to ensure
    // all formatting and headers are exactly as verified.
    // However, since the user might have "edited" metadata in the frontend (unlikely in this flow),
    // or just wants the download. 
    // The previous implementation generated it on client. 
    // We'll keep client-side generation for speed if data is verified, 
    // OR we can trigger a download from backend.
    // Given "Perfect Malayalam", backend generation is safer.
    // But we don't have a "download execution" endpoint for *data* sent back.
    // So we will use the Client-Side generation with the ROBUST data we got from backend.

    import('xlsx').then(XLSX => {
      const ws = XLSX.utils.json_to_sheet(data.map(r => {
        const row: any = {};
        // Map back to Display Headers
        row['S No'] = r.slNo;
        row['Page No'] = r.pageNo;
        row['Box No'] = r.boxNo;
        row['EPIC No'] = r.idCardNo;
        row['Name'] = r.name;
        row['Relation'] = r.relation; // 'Father' etc
        row['Relative Name'] = r.guardianName;
        row['House No'] = r.houseNo;
        row['Age'] = r.age;
        row['Gender'] = r.gender;
        return row;
      }));

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Voters');
      const fileName = `VoterList_Converted_${Date.now()}.xlsx`;
      const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      saveAs(new Blob([excelBuffer], { type: 'application/octet-stream' }), fileName);
    });
  }
}
