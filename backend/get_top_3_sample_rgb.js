const fs = require('fs');
const { PDFDocument, PDFName } = require('pdf-lib');
const { createWorker } = require('tesseract.js');
const { PNG } = require('pngjs');
const zlib = require('zlib');

const pdfPath = 'd:/my work/pdfconvator/2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

// Helper to upscale by 3x (Nearest Neighbor)
function upscale3x(originalPng) {
    const w = originalPng.width;
    const h = originalPng.height;
    const newW = w * 3;
    const newH = h * 3;
    const upscaled = new PNG({ width: newW, height: newH });

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const r = originalPng.data[idx];
            const g = originalPng.data[idx + 1];
            const b = originalPng.data[idx + 2];
            const a = originalPng.data[idx + 3];

            // Fill 3x3 block
            for (let dy = 0; dy < 3; dy++) {
                for (let dx = 0; dx < 3; dx++) {
                    const dIdx = ((y * 3 + dy) * newW + (x * 3 + dx)) * 4;
                    upscaled.data[dIdx] = r;
                    upscaled.data[dIdx + 1] = g;
                    upscaled.data[dIdx + 2] = b;
                    upscaled.data[dIdx + 3] = a;
                }
            }
        }
    }
    return upscaled;
}

// Otsu's method for thresholding
function getOtsuThreshold(grayData, w, h) {
    const histogram = new Array(256).fill(0);
    for (let i = 0; i < w * h; i++) {
        histogram[grayData[i]]++;
    }
    let total = w * h;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * histogram[i];

    let sumB = 0, wB = 0, wF = 0;
    let maxVar = 0, threshold = 0;

    for (let t = 0; t < 256; t++) {
        wB += histogram[t];
        if (wB === 0) continue;
        wF = total - wB;
        if (wF === 0) break;

        sumB += t * histogram[t];
        const mB = sumB / wB;
        const mF = (sum - sumB) / wF;

        const varBetween = wB * wF * (mB - mF) * (mB - mF);
        if (varBetween > maxVar) {
            maxVar = varBetween;
            threshold = t;
        }
    }
    // Safety clamp
    if (threshold < 50) threshold = 50;
    if (threshold > 230) threshold = 230;
    return threshold;
}

async function getSample() {
    console.log("Loading PDF...");
    const data = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(data);
    let streams = [];
    pdfDoc.context.enumerateIndirectObjects().forEach(([ref, obj]) => {
        if (obj && obj.dict && obj.contents) {
            const width = obj.dict.get(PDFName.of('Width'))?.numberValue;
            if (width === 949) streams.push(obj);
        }
    });

    if (streams.length < 3) return;

    const pngRaw = streams[2]; // Page 3
    let buffer = pngRaw.contents;

    const filter = pngRaw.dict.get(PDFName.of('Filter'));
    if (filter && filter.toString().includes('FlateDecode')) {
        try { buffer = zlib.inflateSync(buffer); } catch (e) { }
    }

    const width = 949;
    const height = 1343;

    // Standard RGB
    if (buffer.length !== width * height * 3 && buffer.length === width * height) {
        const newBuf = Buffer.alloc(width * height * 3);
        for (let i = 0; i < buffer.length; i++) {
            const val = buffer[i];
            newBuf[i * 3] = val; newBuf[i * 3 + 1] = val; newBuf[i * 3 + 2] = val;
        }
        buffer = newBuf;
    }

    const records = [];
    const scale = 2.5;
    const startY = 40.5 * scale;
    const cardW = 316.33 * scale;
    const cardH = 126.3 * scale;

    const worker = await createWorker('eng+mal');

    for (let col = 0; col < 3; col++) {
        const row = 0;
        const cardX = col * cardW;
        const cardY = startY + row * cardH;

        const cardData = {
            sNo: col + 61,
            epicNo: '',
            name: '',
            relation: '',
            relativeName: '',
            houseNo: '',
            age: '',
            gender: ''
        };

        const zones = {
            epic: { x: 212, y: 1, w: 102, h: 28, type: 'epic' },
            name: { x: 74, y: 35, w: 240, h: 25, type: 'mal' }, // Start below EPIC (28)
            relationLine: { x: 74, y: 65, w: 240, h: 25, type: 'mal' }, // Start below Name (35+25=60)
            house: { x: 74, y: 92, w: 240, h: 25, type: 'mal' },
            ageGender: { x: 70, y: 115, w: 150, h: 18, type: 'mal' }
        };

        for (const [key, z] of Object.entries(zones)) {
            const zw = Math.floor(z.w * scale);
            const zh = Math.floor(z.h * scale);

            const origX = Math.floor((col * 316.33) + z.x);
            const origY = Math.floor(40.5 + (row * 126.3) + z.y);
            const safeW = Math.min(z.w, width - origX);
            const safeH = Math.min(z.h, height - origY);

            if (safeW <= 0 || safeH <= 0) continue;

            // Extract Gray Data
            const grayData = new Uint8Array(safeW * safeH);
            for (let y = 0; y < safeH; y++) {
                for (let x = 0; x < safeW; x++) {
                    const srcIdx = ((origY + y) * width + (origX + x)) * 3;
                    const r = buffer[srcIdx];
                    const g = buffer[srcIdx + 1];
                    const b = buffer[srcIdx + 2];
                    grayData[y * safeW + x] = Math.floor(0.299 * r + 0.587 * g + 0.114 * b);
                }
            }

            let finalImageForOcr;

            if (key === 'epic') {
                // EPIC: Native resolution, Simple Thresh (190)
                const chunk = new PNG({ width: safeW, height: safeH });
                for (let i = 0; i < safeW * safeH; i++) {
                    const val = grayData[i] < 190 ? 0 : 255;
                    const dstIdx = i * 4;
                    chunk.data[dstIdx] = val;
                    chunk.data[dstIdx + 1] = val;
                    chunk.data[dstIdx + 2] = val;
                    chunk.data[dstIdx + 3] = 255;
                }
                finalImageForOcr = chunk;
            } else {
                // Malayalam Fields: Otsu + 3x Upscale
                const threshold = getOtsuThreshold(grayData, safeW, safeH);

                const chunk = new PNG({ width: safeW, height: safeH });
                for (let i = 0; i < safeW * safeH; i++) {
                    const val = grayData[i] < threshold ? 0 : 255;
                    const dstIdx = i * 4;
                    chunk.data[dstIdx] = val;
                    chunk.data[dstIdx + 1] = val; // Grayscale
                    chunk.data[dstIdx + 2] = val;
                    chunk.data[dstIdx + 3] = 255;
                }
                finalImageForOcr = upscale3x(chunk);
            }

            if (col === 0 && key === 'name') {
                fs.writeFileSync(`debug_hybrid_col0_${key}.png`, PNG.sync.write(finalImageForOcr));
            }

            await worker.setParameters({
                tessedit_pageseg_mode: key === 'epic' ? '7' : '6',
                tessedit_char_whitelist: key === 'epic' ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' : ''
            });

            const ret = await worker.recognize(PNG.sync.write(finalImageForOcr));
            let val = (ret.data.text || '').trim();

            if (key === 'epic') {
                val = val.toUpperCase().replace(/[^A-Z0-9]/g, '');
                // Heuristics
                if (val.includes('BOF')) val = val.replace('BOF', 'SOF');
                if (val.length > 3 && val[3] === 'O') val = val.substring(0, 3) + '0' + val.substring(4);
                cardData.epicNo = val;
            }
            else if (key === 'name') {
                val = val.replace(/^.*:/, '').trim();
                cardData.name = val;
            }
            else if (key === 'relationLine') {
                if (val.includes('അച്ഛന്റെ') || val.includes('Father')) cardData.relation = 'Father';
                else if (val.includes('ഭർത്താവിന്റെ') || val.includes('Husband')) cardData.relation = 'Husband';
                else if (val.includes('മാതാവിന്റെ') || val.includes('Mother')) cardData.relation = 'Mother';

                let relName = val.replace(/.*[:\-]/, '').trim();
                relName = relName.replace(/അച്ഛന്റെ പേര്|ഭർത്താവിന്റെ പേര്|മാതാവിന്റെ പേര്/g, '').trim();
                cardData.relativeName = relName;
                if (!cardData.relativeName && val.length > 3) cardData.relativeName = val;
            }
            else if (key === 'house') {
                val = val.replace(/.*No|.*നമ്പർ/, '').replace(/[:\-]/, '').trim();
                cardData.houseNo = val;
            }
            else if (key === 'ageGender') {
                const ageMatch = val.match(/(\d{2})/);
                if (ageMatch) cardData.age = ageMatch[1];
                if (val.includes('സ്ത്രീ') || val.includes('Fem')) cardData.gender = 'Female';
                else if (val.includes('പുരു') || val.includes('Male')) cardData.gender = 'Male';
            }
        }
        records.push(cardData);
    }

    await worker.terminate();
    console.log("--- FINAL HYBRID SAMPLE OUTPUT ---");
    console.log(JSON.stringify(records, null, 2));
}

getSample().catch(console.error);
