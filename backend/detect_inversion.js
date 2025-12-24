const fs = require('fs');
const { PDFDocument, PDFName } = require('pdf-lib');
const { PNG } = require('pngjs');
const zlib = require('zlib');

const pdfPath = 'd:/my work/pdfconvator/2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

async function detectInversion() {
    const data = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(data);
    let streams = [];
    pdfDoc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
        if (obj && obj.dict && obj.contents) {
            const width = obj.dict.get(PDFName.of('Width'))?.numberValue;
            if (width === 949) streams.push(obj);
        }
    });

    const pngRaw = streams[2]; // Page 3
    let buffer = pngRaw.contents;
    if (pngRaw.dict.get(PDFName.of('Filter'))?.name === 'FlateDecode') buffer = zlib.inflateSync(buffer);
    const width = 949, height = pngRaw.dict.get(PDFName.of('Height')).numberValue;
    const isRGB = buffer.length === width * height * 3;

    // EPIC Zone (roughly) x=215, y=1, w=100, h=30
    const ex = 215, ey = 1, ew = 100, eh = 30;
    const startY = 40.5;

    let sum = 0, count = 0;
    for (let y = 0; y < eh; y++) {
        for (let x = 0; x < ew; x++) {
            const sY = Math.floor(startY + ey + y), sX = Math.floor(ex + x);
            if (sX < width && sY < height) {
                let v = 255;
                if (isRGB) {
                    const idx = (sY * width + sX) * 3;
                    v = Math.floor(0.299 * buffer[idx] + 0.587 * buffer[idx + 1] + 0.114 * buffer[idx + 2]);
                } else v = buffer[sY * width + sX];
                sum += v; count++;
            }
        }
    }
    console.log(`Average Intensity of EPIC Zone: ${sum / count}`);
    if (sum / count < 128) console.log("DETECTED INVERTED EPIC ZONE (Dark background)");
    else console.log("EPIC Zone is White background");
}

detectInversion().catch(console.error);
