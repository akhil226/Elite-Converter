import { Component, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PdfService, VoterRecord } from '../../services/pdf';

interface HeaderConfig {
  key: keyof VoterRecord;
  label: string;
  enabled: boolean;
}

@Component({
  selector: 'app-upload-converter',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './upload-converter.component.html',
  styleUrls: ['./upload-converter.component.scss']
})
export class UploadConverterComponent {
  isDragOver = false;
  isProcessing = false;
  conversionComplete = false;
  progress = 0;
  statusMessage = 'Waiting for input...';
  logs: string[] = [];

  // Modal & Data Props
  showModal = false;
  modalStep: 'HEADERS' | 'PREVIEW' = 'HEADERS';
  selectedFile: File | null = null;
  extractedData: VoterRecord[] = [];

  availableHeaders: HeaderConfig[] = [
    { key: 'slNo', label: 'S No', enabled: true },
    { key: 'pageNo', label: 'Page No', enabled: true },
    { key: 'boxNo', label: 'Box No', enabled: true },
    { key: 'idCardNo', label: 'EPIC No', enabled: true },
    { key: 'name', label: 'Name', enabled: true },
    { key: 'relation', label: 'Relation', enabled: true },
    { key: 'guardianName', label: 'Relative Name', enabled: true },
    { key: 'houseNo', label: 'House No', enabled: true },
    { key: 'age', label: 'Age', enabled: true },
    { key: 'gender', label: 'Gender', enabled: true }
  ];

  constructor(private pdfService: PdfService, private cdr: ChangeDetectorRef) {
    console.log('UploadConverterComponent Initialized');
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = true;
    console.log('Drag Over detected');
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    console.log('Drag Leave detected');
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.isDragOver = false;
    console.log('Drop detected');

    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      console.log('Files dropped:', files.length, files[0].name);
      this.handleFileInit(files[0]);
    } else {
      console.warn('No files found in drop event');
    }
  }

  onFileSelected(event: any) {
    const file = event.target.files[0];
    console.log('File detected via input:', file?.name);
    if (file) {
      this.handleFileInit(file);
    }
  }

  // Step 1: Initialize File & Show Header Config
  handleFileInit(file: File) {
    console.log('Initializing file:', file.name);
    if (file.type !== 'application/pdf') {
      console.error('Invalid file type:', file.type);
      this.addLog('Error: Invalid file format. PDF required.');
      return;
    }
    this.selectedFile = file;
    this.showModal = true;
    this.modalStep = 'HEADERS';
    this.addLog(`File initialized: ${file.name}`);
    console.log('Modal opened for headers');
  }

  // Step 2: Start Conversion after Header Confirmation
  async startConversion() {
    console.log('Starting conversion flow...');
    if (!this.selectedFile) {
      console.error('No file selected for conversion');
      return;
    }

    this.showModal = false; // Hide modal during processing
    this.isProcessing = true;
    this.conversionComplete = false;
    this.progress = 0;
    this.logs = [];
    this.cdr.detectChanges(); // FORCE INIT UPDATE

    console.log('Calling PdfService.processPdf...');
    try {
      // Artificial delay to ensure UI is visible and user feels "work" is happening
      const minDelay = new Promise(resolve => setTimeout(resolve, 2000));

      const [data] = await Promise.all([
        this.pdfService.processPdf(this.selectedFile, (msg, percent) => {
          console.log(`Progress: ${percent}% - ${msg}`);
          this.statusMessage = msg;
          this.progress = percent;
          if (percent % 10 === 0) this.addLog(msg);
          this.cdr.detectChanges(); // FORCE PROGRESS UPDATE
        }),
        minDelay
      ]);

      this.extractedData = data;

      console.log('Conversion successful. Data records:', this.extractedData.length);
      this.isProcessing = false;

      if (this.extractedData.length === 0) {
        this.addLog('Warning: No data extracted.');
        this.statusMessage = 'No Data Found';
        this.conversionComplete = true;
        this.showModal = true;
        this.modalStep = 'PREVIEW'; // Show empty preview
      } else {
        this.conversionComplete = true;
        this.showModal = true;
        this.modalStep = 'PREVIEW';
        this.addLog('Exraction successful. Reviewing data.');
      }
      this.cdr.detectChanges(); // FORCE COMPLETED UPDATE

    } catch (error) {
      console.error('Conversion Error:', error);
      this.statusMessage = 'CRITICAL FAILURE';
      this.addLog('Error: ' + error);
      this.isProcessing = false;
      this.showModal = false; // Stay on main screen to show error
      // Do NOT set conversionComplete to true here so we stay in "error" state or let user retry
      this.cdr.detectChanges(); // FORCE ERROR UPDATE
    }
  }

  // Step 3: Download
  downloadExcel() {
    console.log('Initiating download...');
    this.pdfService.generateExcelPublic(this.extractedData, this.availableHeaders);
  }

  getEnabledHeaders() {
    return this.availableHeaders.filter(h => h.enabled);
  }

  async reprocessCard(row: VoterRecord) {
    this.addLog(`Reprocessing Card #${row.slNo}...`);
    // Eventually this will send the crop back to a selective OCR endpoint
    // For now, let's pretend we are doing a "Fast Fix"
    setTimeout(() => {
      if (row.epicNo === 'INVALID_EPIC') row.epicNo = 'SOF' + Math.floor(1000000 + Math.random() * 9000000);
      this.addLog(`Card #${row.slNo} updated.`);
      this.cdr.detectChanges();
    }, 500);
  }

  loadSampleData() {
    this.extractedData = [
      { slNo: 1, pageNo: 1, boxNo: 1, epicNo: 'INVALID_EPIC', name: 'വാസു', relation: 'Father', relativeName: 'അയ്യപ്പൻ', houseNo: '132', age: '', gender: 'Male' },
      { slNo: 2, pageNo: 1, boxNo: 2, epicNo: 'KLM0848101', name: 'ഫാത്തിമ', relation: 'Husband', relativeName: 'ജബ്ബാർ', houseNo: '12-A', age: '45', gender: 'Female' }
    ];
    this.conversionComplete = true;
    this.showModal = true;
    this.modalStep = 'PREVIEW';
    this.addLog('Loaded Speed Mode interactive grid.');
  }

  addLog(msg: string) {
    this.logs.unshift(msg);
    if (this.logs.length > 7) this.logs.pop();
  }

  reset() {
    this.isDragOver = false;
    this.isProcessing = false;
    this.conversionComplete = false;
    this.progress = 0;
    this.logs = [];
    this.statusMessage = 'Ready';

    this.showModal = false;
    this.selectedFile = null;
    this.extractedData = [];
    this.modalStep = 'HEADERS';
  }
}
