const fs = require('fs');
const { PDFDocument, PDFName } = require('pdf-lib');
const zlib = require('zlib');

const pdfPath = 'd:/my work/pdfconvator/2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

async function detectGrid() {
    const data = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(data);
    let streams = [];
    pdfDoc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
        if (obj && obj.dict && obj.contents) {
            const width = obj.dict.get(PDFName.of('Width'))?.numberValue;
            if (width === 949) streams.push(obj);
        }
    });

    const s = streams[2]; // Page 3
    let buffer = s.contents;
    if (s.dict.get(PDFName.of('Filter'))?.name === 'FlateDecode') buffer = zlib.inflateSync(buffer);
    const width = 949, height = s.dict.get(PDFName.of('Height')).numberValue;

    console.log(`Detecting lines in ${width}x${height} image...`);

    // Horizontal Line Detection
    let hLines = [];
    for (let y = 0; y < height; y++) {
        let blackCount = 0;
        for (let x = 0; x < width; x++) if (buffer[y * width + x] < 128) blackCount++;
        if (blackCount > width * 0.8) hLines.push(y);
    }

    // Vertical Line Detection
    let vLines = [];
    for (let x = 0; x < width; x++) {
        let blackCount = 0;
        for (let y = 0; y < height; y++) if (buffer[y * width + x] < 128) blackCount++;
        if (blackCount > height * 0.5) vLines.push(x);
    }

    console.log("Found Horizontal Lines at Y:", hLines);
    console.log("Found Vertical Lines at X:", vLines);
}

detectGrid().catch(console.error);
