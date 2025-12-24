const fs = require('fs');
const { PDFDocument, PDFName, PDFStream } = require('pdf-lib');
const { createWorker } = require('tesseract.js');
const { PNG } = require('pngjs');
const zlib = require('zlib');

const pdfPath = 'd:/my work/pdfconvator/2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

async function verify() {
    const data = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(data);

    let streams = [];
    pdfDoc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
        if (obj instanceof PDFStream) {
            const width = obj.dict.get(PDFName.of('Width'))?.numberValue;
            if (width === 949) streams.push(obj);
        }
    });

    const pngStream = streams[2]; // Page 3
    let buffer = pngStream.contents;
    const filter = pngStream.dict.get(PDFName.of('Filter'));
    if (filter?.name === 'FlateDecode') buffer = zlib.inflateSync(buffer);

    const width = 949;
    const height = pngStream.dict.get(PDFName.of('Height')).numberValue;

    // GRAYSCALE TO RGBA
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        const g = buffer[i] || 0;
        rgba[i * 4] = g;
        rgba[i * 4 + 1] = g;
        rgba[i * 4 + 2] = g;
        rgba[i * 4 + 3] = 255;
    }

    const scale = 2;
    const upW = width * scale;
    const upH = height * scale;
    const upPng = new PNG({ width: upW, height: upH });
    for (let y = 0; y < upH; y++) for (let x = 0; x < upW; x++) {
        const sX = Math.floor(x / scale);
        const sY = Math.floor(y / scale);
        const sIdx = (sY * width + sX) * 4;
        const dIdx = (y * upW + x) * 4;
        upPng.data[dIdx] = rgba[sIdx];
        upPng.data[dIdx + 1] = rgba[sIdx + 1];
        upPng.data[dIdx + 2] = rgba[sIdx + 2];
        upPng.data[dIdx + 3] = rgba[sIdx + 3];
    }

    const cardW = 316.33 * scale, cardH = 126.3 * scale, startY = 40 * scale;
    const bc = new PNG({ width: Math.floor(cardW), height: Math.floor(cardH) });
    for (let y = 0; y < bc.height; y++) for (let x = 0; x < bc.width; x++) {
        const sIdx = (Math.floor(startY + y) * upW + x) * 4;
        bc.data[(y * bc.width + x) * 4] = upPng.data[sIdx];
        bc.data[(y * bc.width + x) * 4 + 1] = upPng.data[sIdx + 1];
        bc.data[(y * bc.width + x) * 4 + 2] = upPng.data[sIdx + 2];
        bc.data[(y * bc.width + x) * 4 + 3] = upPng.data[sIdx + 3];
    }

    fs.writeFileSync('vasu_card_debug.png', PNG.sync.write(bc));
    console.log("Saved vasu_card_debug.png");

    const worker = await createWorker('eng+mal');
    const { data: { text } } = await worker.recognize(PNG.sync.write(bc));
    console.log("Extracted Text for Vasu Card:");
    console.log(text);
    await worker.terminate();
}

verify().catch(console.error);
