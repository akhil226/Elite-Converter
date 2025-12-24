const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { PDFDocument } = require('pdf-lib');
const { createWorker } = require('tesseract.js');
const { PNG } = require('pngjs');
const zlib = require('zlib');
const xlsx = require('xlsx');

const app = express();
app.use(cors());
app.use(express.json({ limit: '60mb' }));

app.get('/', (req, res) => {
    res.send('PDF Convator Backend is Running!');
});

const UPLOADS_DIR = path.join(__dirname, 'uploads');
const OUTPUTS_DIR = path.join(__dirname, 'outputs');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR);
if (!fs.existsSync(OUTPUTS_DIR)) fs.mkdirSync(OUTPUTS_DIR);

function medianFilter3x3(data, width, height) {
    const result = new Uint8Array(data.length);
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const vals = [];
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    vals.push(data[(y + dy) * width + (x + dx)]);
                }
            }
            vals.sort((a, b) => a - b);
            result[y * width + x] = vals[4];
        }
    }
    return result;
}

function sharpen(data, width, height) {
    const result = new Uint8Array(data.length);
    const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            let sum = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const idx = (y + dy) * width + (x + dx);
                    sum += data[idx] * kernel[(dy + 1) * 3 + (dx + 1)];
                }
            }
            result[y * width + x] = Math.min(255, Math.max(0, sum));
        }
    }
    return result;
}

function getOtsuThreshold(data, width, height) {
    const hist = new Array(256).fill(0);
    for (let i = 0; i < data.length; i++) hist[data[i]]++;
    let total = data.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, wF = 0, maxVar = 0, threshold = 0;
    for (let i = 0; i < 256; i++) {
        wB += hist[i];
        if (wB === 0) continue;
        wF = total - wB;
        if (wF === 0) break;
        sumB += i * hist[i];
        let mB = sumB / wB;
        let mF = (sum - sumB) / wF;
        let varBetween = wB * wF * (mB - mF) * (mB - mF);
        if (varBetween > maxVar) {
            maxVar = varBetween;
            threshold = i;
        }
    }
    return threshold;
}

function upscale3x(png) {
    const newWidth = png.width * 3;
    const newHeight = png.height * 3;
    const result = new PNG({ width: newWidth, height: newHeight });
    for (let y = 0; y < newHeight; y++) {
        for (let x = 0; x < newWidth; x++) {
            const srcIdx = (Math.floor(y / 3) * png.width + Math.floor(x / 3)) * 4;
            const dstIdx = (y * newWidth + x) * 4;
            result.data[dstIdx] = png.data[srcIdx];
            result.data[dstIdx + 1] = png.data[srcIdx + 1];
            result.data[dstIdx + 2] = png.data[srcIdx + 2];
            result.data[dstIdx + 3] = png.data[srcIdx + 3];
        }
    }
    return result;
}

function applyBinarization(png) {
    const width = png.width;
    const height = png.height;
    const gray = new Uint8Array(width * height);

    // 1. Convert to Grayscale
    for (let i = 0; i < width * height; i++) {
        const idx = i * 4;
        // Luminance formula
        gray[i] = Math.round(0.299 * png.data[idx] + 0.587 * png.data[idx + 1] + 0.114 * png.data[idx + 2]);
    }

    // 2. Calculate Otsu Threshold
    const threshold = getOtsuThreshold(gray, width, height);

    // 3. Apply Threshold (Binarize)
    for (let i = 0; i < width * height; i++) {
        const idx = i * 4;
        const val = gray[i] >= threshold ? 255 : 0;
        png.data[idx] = val;
        png.data[idx + 1] = val;
        png.data[idx + 2] = val;
        // Alpha remains
    }
    return png;
}

function repairEpic(text) {
    // V15.2.3 Ultra-Aggressive Hunter
    const normalized = text.toUpperCase()
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/[^A-Z0-9]/g, ' ');

    // Strategy 1: Look for perfect 10-char codes
    const perfect = normalized.match(/[A-Z]{3}[0-9]{7}/g);
    if (perfect && perfect.length > 0) return perfect[0];

    // Strategy 2: Look for 3 letters followed by 7+ digits
    const pattern1 = normalized.match(/[A-Z]{3}\s*[0-9]{7,9}/g);
    if (pattern1) {
        for (let m of pattern1) {
            let clean = m.replace(/\s/g, '');
            if (clean.length >= 10) return clean.substring(0, 10);
        }
    }

    // Strategy 3: Scan for any alphanumeric 8-12 char block
    const potentialMatches = normalized.match(/[A-Z0-9]{8,12}/g) || [];
    for (let m of potentialMatches) {
        let candidate = m.replace(/\s/g, '');
        if (candidate.length >= 8 && candidate.length <= 12) {
            // Fix common OCR substitutions
            let prefix = candidate.substring(0, 3).replace(/[0-9]/g, (c) => ({ '0': 'O', '1': 'I', '5': 'S', '8': 'B' }[c] || c));
            let suffix = candidate.substring(3).replace(/[A-Z]/g, (c) => ({ 'O': '0', 'I': '1', 'S': '5', 'B': '8', 'Z': '2', 'G': '6' }[c] || c));
            let epic = (prefix + suffix);

            // Return if it looks like an EPIC
            if (epic.length >= 9 && /^[A-Z]{3}[0-9]+/.test(epic)) {
                return epic.substring(0, 10);
            }
        }
    }

    return "Not Found";
}

function intelligentParse(malText, engText, defaultId = 0, pageNo = 1) {
    // Stage 1: Normalize Character sets (Strip ZWNJ, etc)
    const rawMal = malText.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const rawEng = engText.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();

    console.log(`\n--- Card Diagnostic [SNo: ${defaultId}, Page: ${pageNo}] ---`);
    console.log(`MAL_RAW: ${rawMal.substring(0, 100)}...`);
    console.log(`ENG_RAW: ${rawEng.substring(0, 100)}...`);

    // Noise includes viewer artifacts
    const noise = /ഫോട്ടോ|ലഭ്യമാണ്|Photo|Available|വയസ്സ്|വര|നിലഃ|നില|ഫോടോ|ഹോട്ടോ|ട്ടോ|ഫോട്ടോ|ഭ്യമാണ്|ഞ്ഞ|ഞ്ഞാ|ു്|ഞു|ഞ|്ട|ഞ്ഞ|ൾ|ൽ|ട;|ലഭൃമാണ്|ലഭൃമാ|ലഭൃ|സൂ|സ്ന|ലഫ്യമാണ്|ഫൊട്ടൊ|ഭോടോ|ഘോടോ|ലഭ്യൂമാണ്|EROLLGEN|Revision|FinalRoll|WI_removed|400%|\d+\s*\/\s*43|ഫോട|ഫാട|ഫട|ne\b|ees|es|&|ബിജ|ഭഏ|ലല|ളള|ഫര|sna/gi;
    const cleanFragments = /(?:പേര്\s*[:|-]|പേര\s*[:|-]|പേറ്\s*[:|-]|്റെ\s*പേര്|്റെ|ടു നമ്പര്|ടുനമ്പ|നന്പര്|വിട്ടു നമ്പര്‍|നമ്പ|നമ|പ്പര്|പ്പർ|പ്പൽ|ര്|ഭോടോ|ഘോടോ|പേര്‍)\s*/g;

    const res = {
        sNo: defaultId,
        pageNo: pageNo,
        boxNo: defaultId,
        epicNo: 'Not Found',
        name: 'Not Found',
        relation: 'അച്ഛൻ',
        relativeName: 'Not Found',
        houseNo: 'Not Found',
        age: '-',
        gender: '-'
    };

    // EPIC HUNTER prefers English Pass
    res.epicNo = repairEpic(rawEng);
    if (res.epicNo === 'Not Found') res.epicNo = repairEpic(rawMal);

    // ZONE SPLITTER
    const lines = rawMal.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    let relIdx = -1, houseIdx = -1, vitalsIdx = -1;
    const relRegex = /അച്ഛൻ|പിതാ|ഭർത്താ|മാതാ|അമ്മ|രക്ഷാ|ഭര്ത്താ|അച്ഛന|അമ്മയുടെ|രക്ഷക/gi;
    const houseRegex = /വീട്|വീട്ടുനമ്പർ|ടു നമ്പ്|ടുനമ്പ|House|നമ്പര്|നമ്പ|നന്പര്|വീട്ടുനബര്|വീട്ടു|വിട്ടു|വിടു|നബര്|ടു/gi;
    const ageRegex = /പ്രായം|Age|ലായം/gi;

    lines.forEach((l, i) => {
        if (relRegex.test(l) && relIdx === -1) relIdx = i;
        if (houseRegex.test(l) && houseIdx === -1) houseIdx = i;
        if (ageRegex.test(l) && vitalsIdx === -1) vitalsIdx = i;
    });

    // Name Zone
    if (relIdx > 0) {
        let nameLines = lines.slice(0, relIdx);
        // Filter out lines that are just numbers or small noise
        nameLines = nameLines.filter(l => !/^\d+$/.test(l) && l.length > 2);

        // Remove known noise prefixes from the first line if present
        if (nameLines.length > 0) {
            nameLines[0] = nameLines[0].replace(/^(?:[\d\]\)\.\-\s%=:&]+|[a-zA-Z0-9]{7,12})\s*/, ''); // Remove leaked IDs/numbers at start
        }

        res.name = nameLines.join(' ').replace(cleanFragments, '').trim();
    } else if (lines.length > 0) {
        // Fallback: If no relation keyword is found, assume Line 1 (and maybe Line 2) is Name
        // But exclude lines that look like a House No or EPIC
        let potentialName = lines[0];
        // If line 0 is very short or just a number, try line 1
        if (potentialName.length < 3 || /^\d+$/.test(potentialName)) {
            if (lines.length > 1) potentialName = lines[1];
        }

        potentialName = potentialName.replace(/^(?:[\d\]\)\.\-\s%=:&]+|[a-zA-Z0-9]{7,12})\s*/, '');
        res.name = potentialName.replace(cleanFragments, '').trim();
    }

    // Relation Zone
    if (relIdx !== -1) {
        let end = houseIdx !== -1 ? houseIdx : (vitalsIdx !== -1 ? vitalsIdx : lines.length);
        let gradLines = lines.slice(relIdx, end);
        let gradText = gradLines.join(' ');

        if (/ഭർത്താ|ഭര്ത്താ/.test(gradText)) res.relation = 'ഭർത്താവ്';
        else if (/മാതാ|അമ്മ/.test(gradText)) res.relation = 'അമ്മ';
        else if (/രക്ഷാ|രക്ഷക/.test(gradText)) res.relation = 'മറ്റുള്ളവർ';

        res.relativeName = gradText.replace(relRegex, '').replace(cleanFragments, '').trim();
    }

    // House Zone
    if (houseIdx !== -1) {
        let end = vitalsIdx !== -1 ? vitalsIdx : lines.length;
        let houseLines = lines.slice(houseIdx, end);
        res.houseNo = houseLines.join(' ').replace(houseRegex, '').replace(/^[:|.|-|\s/]+/, '').trim();
        if (res.houseNo.length > 0) res.houseNo = '/ ' + res.houseNo;
    }

    // Vitals Zone
    if (vitalsIdx !== -1) {
        let vitalLine = lines[vitalsIdx];
        const ageMatch = vitalLine.match(/\d+/);
        if (ageMatch) res.age = ageMatch[0];
        if (/സ്ത്രീ|സ്ത്ര|ശ്|Female|സൂ|സ്ന|സ്തി|സ്|സി|സ്ത്ീ/.test(vitalLine)) res.gender = 'സ്ത്രീ';
        else if (/പുരുഷൻ|പുരു|Male|പുര/.test(vitalLine)) res.gender = 'പുരുഷൻ';
    }

    // Cleanup debris and border artifacts
    ['name', 'relativeName', 'houseNo'].forEach(key => {
        if (res[key]) {
            // Remove border artifacts (lines, dashes, pipes, brackets)
            res[key] = res[key].replace(/^[—_\-|।\[\]\(\)\s%=&:]+/, '').replace(/[—_\-|।\[\]\(\)\s%=&:]+$/, '');
            // Remove EPIC numbers that leaked into name (10 chars or 9-10 digit sequences)
            res[key] = res[key].replace(/[A-Z]{3}[0-9]{7}/g, '').replace(/\b[0-9]{9,10}\b/g, '');
            // Remove standalone English letters and numbers at start (OCR noise)
            res[key] = res[key].replace(/^[A-Z]{1,3}\s+/, '').replace(/^\d+[\]|\)]\s*/, '');
            // Remove "വിന:" prefix from names
            res[key] = res[key].replace(/^വിന:\s*/, '');
            // Remove leading colons and symbols
            res[key] = res[key].replace(/^[:|\\s]+/, '');
            // Apply noise filter
            res[key] = res[key].replace(noise, '').replace(/[ ]+/g, ' ').trim();
            if (res[key].length < 2) res[key] = 'Not Found';
        }
    });
    if (res.houseNo !== 'Not Found' && !res.houseNo.startsWith('/')) res.houseNo = '/ ' + res.houseNo;

    console.log(`FINAL_EPIC: ${res.epicNo}`);
    return res;
}

app.post('/api/ocr-card-batch', async (req, res) => {
    const { images, pageNo } = req.body;
    if (!images || !Array.isArray(images)) return res.status(400).send('No images');

    console.log(`[OCR-V15.2 DUAL-ENGINE] Processing Page ${pageNo}...`);
    const workerMal = await createWorker('eng+mal');
    const workerEng = await createWorker('eng');

    const results = [];
    const baseId = (pageNo - 1) * 30;

    // DEBUG: Save specific cropped images for inspection
    const SAMPLES_DIR = path.join(__dirname, 'cropped_samples');
    if (!fs.existsSync(SAMPLES_DIR)) fs.mkdirSync(SAMPLES_DIR);

    let samplesToSave = [];
    if (pageNo === 1) {
        samplesToSave = [0, 1, 2, 5, 15]; // Cards 1, 2, 3, 6, 16
    } else if (pageNo === 2) {
        samplesToSave = [0, 4, 28]; // Cards 31, 35, 59 (indices 0, 4, 28 on Page 2)
    }

    for (let idx of samplesToSave) {
        if (idx < images.length) {
            try {
                const buffer = Buffer.from(images[idx].replace(/^data:image\/\w+;base64,/, ""), 'base64');
                const cardNo = baseId + idx + 1;
                const filename = `page${pageNo}_card${cardNo}_crop.png`;
                fs.writeFileSync(path.join(SAMPLES_DIR, filename), buffer);
                console.log(`[DEBUG] Saved cropped sample: ${filename}`);
            } catch (err) {
                console.log(`[DEBUG] Failed to save sample card ${baseId + idx + 1}:`, err.message);
            }
        }
    }

    for (let i = 0; i < images.length; i++) {
        try {
            const buffer = Buffer.from(images[i].replace(/^data:image\/\w+;base64,/, ""), 'base64');
            const pngRaw = PNG.sync.read(buffer);
            const { width, height } = pngRaw;

            // Preprocessing
            const upscaled = upscale3x(pngRaw);
            applyBinarization(upscaled); // Apply high-contrast binarization
            const pngBuffer = PNG.sync.write(upscaled);

            // PASS 1: English (EPIC FOCUS)
            const { data: { text: engText } } = await workerEng.recognize(pngBuffer);

            // PASS 2: Malayalam (DETAILS FOCUS)
            await workerMal.setParameters({ tessedit_pageseg_mode: '6' });
            const { data: { text: malText } } = await workerMal.recognize(pngBuffer);

            results.push(intelligentParse(malText, engText, baseId + i + 1, pageNo));
        } catch (err) { console.error(`OCR Error Box ${i + 1}:`, err); }
    }

    await workerMal.terminate();
    await workerEng.terminate();
    res.json(results);
});

app.post('/api/download-excel', async (req, res) => {
    const { data } = req.body;
    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.json_to_sheet(data.map(item => ({
        'S No': item.sNo,
        'Page No': item.pageNo,
        'Box No': item.boxNo,
        'EPIC No': item.epicNo,
        'Name': item.name,
        'Relation': item.relation,
        'Relative Name': item.relativeName,
        'House No': item.houseNo,
        'Age': item.age,
        'Gender': item.gender
    })), { header: ['S No', 'Page No', 'Box No', 'EPIC No', 'Name', 'Relation', 'Relative Name', 'House No', 'Age', 'Gender'] });
    xlsx.utils.book_append_sheet(wb, ws, 'VoterRoll');
    const outPath = path.join(OUTPUTS_DIR, `voter_roll_${Date.now()}.xlsx`);
    fs.writeFileSync(outPath, xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    res.download(outPath);
});

app.listen(3000, () => console.log('Server running on http://localhost:3000'));
