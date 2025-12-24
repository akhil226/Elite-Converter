const { createWorker } = require('tesseract.js');
const fs = require('fs');

// V15.2.1 Integrated Repair
function repairEpic(text) {
    const normalized = text.toUpperCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[^A-Z0-9]/g, ' ');
    const potentialMatches = normalized.match(/[A-Z0-9]{3,4}[0-9]{5,7}|[A-Z0-9]{10}/g) || [];
    for (let m of potentialMatches) {
        let candidate = m.replace(/\s/g, '');
        if (candidate.length >= 7 && candidate.length <= 11) {
            let prefix = candidate.substring(0, 3).replace(/[0-9]/g, (c) => ({ '0': 'O', '1': 'I', '5': 'S', '8': 'B' }[c] || c));
            let suffix = candidate.substring(3).replace(/[A-Z]/g, (c) => ({ 'O': '0', 'I': '1', 'S': '5', 'B': '8', 'Z': '2' }[c] || c));
            let epic = (prefix + suffix).substring(0, 10);
            if (/^[A-Z]{3}[0-9]{7}$/.test(epic)) return epic;
        }
    }
    return "Not Found";
}

function intelligentParse(malText, engText, defaultId = 0) {
    const rawMal = malText.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const rawEng = engText.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const noise = /ഫോട്ടോ|ലഭ്യമാണ്|Photo|Available|വയസ്സ്|വര|നിലഃ|നില|ഫോടോ|ഹോട്ടോ|ട്ടോ|ഫോട്ടോ|ഭ്യമാണ്|ഞ്ഞ|ഞ്ഞാ|ു്|ഞു|ഞ|്ട|ഞ്ഞ|ൾ|ൽ|ട;|ലഭൃമാണ്|ലഭൃമാ|ലഭൃ|സൂ|സ്ന|ലഫ്യമാണ്|ഫൊട്ടൊ|ഭോടോ|ഘോടോ|ലഭ്യൂമാണ്/g;
    const cleanFragments = /(?:്റെ|ടു നമ്പര്|ടുനമ്പ|നന്പര്|വിട്ടു നമ്പര്‍|നമ്പ|നമ|പ|പേര്|പേര|പേറ്|പ്പര്|പ്പർ|പ്പൽ|ര്|ഭോടോ|ഘോടോ|പേര്‍)\s*[:|.|-]?/g;

    const res = {
        sNo: defaultId,
        epicNo: 'Not Found',
        name: 'Not Found',
        relation: 'അച്ഛൻ',
        relativeName: 'Not Found',
        houseNo: 'Not Found',
        age: '-',
        gender: '-'
    };

    res.epicNo = repairEpic(rawEng);
    const lines = rawMal.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    let relIdx = -1, houseIdx = -1, vitalsIdx = -1;
    const relRegex = /അച്ഛൻ|പിതാ|ഭർത്താ|മാതാ|അമ്മ|രക്ഷാ|ഭര്ത്താ|അച്ഛന|അമ്മയുടെ|രക്ഷക/;
    const houseRegex = /വീട്|വീട്ടുനമ്പർ|ടു നമ്പ്|ടുനമ്പ|House|നമ്പര്|നമ്പ|നന്പര്|വീട്ടുനബര്|വീട്ടു/;
    const ageRegex = /പ്രായം|Age/;

    lines.forEach((l, i) => {
        if (relRegex.test(l) && relIdx === -1) relIdx = i;
        if (houseRegex.test(l) && houseIdx === -1) houseIdx = i;
        if (ageRegex.test(l) && vitalsIdx === -1) vitalsIdx = i;
    });

    if (relIdx > 0) {
        let nameLines = lines.slice(0, relIdx);
        if (nameLines.length > 0 && /^\d+$/.test(nameLines[0])) nameLines.shift();
        res.name = nameLines.join(' ').replace(cleanFragments, '').trim();
    }
    if (relIdx !== -1) {
        let end = houseIdx !== -1 ? houseIdx : (vitalsIdx !== -1 ? vitalsIdx : lines.length);
        let gradLines = lines.slice(relIdx, end);
        let gradText = gradLines.join(' ');
        if (/ഭർത്താ|ഭര്ത്താ/.test(gradText)) res.relation = 'ഭർത്താവ്';
        else if (/മാതാ|അമ്മ/.test(gradText)) res.relation = 'അമ്മ';
        res.relativeName = gradText.replace(relRegex, '').replace(cleanFragments, '').trim();
    }
    if (houseIdx !== -1) {
        let end = vitalsIdx !== -1 ? vitalsIdx : lines.length;
        let houseLines = lines.slice(houseIdx, end);
        res.houseNo = houseLines.join(' ').replace(houseRegex, '').replace(/^[:|.|-|\s/]+/, '').trim();
    }
    if (vitalsIdx !== -1) {
        let vitalLine = lines[vitalsIdx];
        const ageMatch = vitalLine.match(/\d+/);
        if (ageMatch) res.age = ageMatch[0];
        if (/സ്ത്രീ|സ്ത്ര|ശ്|Female|സൂ|സ്ന|സ്തി|സ്|സി|സ്ത്ീ/.test(vitalLine)) res.gender = 'സ്ത്രീ';
        else if (/പുരുഷൻ|പുരു|Male|പുര/.test(vitalLine)) res.gender = 'പുരുഷൻ';
    }

    ['name', 'relativeName', 'houseNo'].forEach(key => {
        if (res[key]) {
            res[key] = res[key].replace(noise, '').replace(/[ ]+/g, ' ').trim();
            if (res[key].length < 2) res[key] = 'Not Found';
        }
    });
    if (res.houseNo !== 'Not Found' && !res.houseNo.startsWith('/')) res.houseNo = '/ ' + res.houseNo;

    return res;
}

async function runTest() {
    console.log('--- FINAL EXCEL PREVIEW TEST [V15.2.1] ---');
    const workerMal = await createWorker('eng+mal');
    const workerEng = await createWorker('eng');

    const samples = [
        { path: 'C:/Users/Admin/.gemini/antigravity/brain/280f6eb4-07d0-465d-8d17-c4435ebb8851/card1_sample_1766524709858.png', id: 1 },
        { path: 'C:/Users/Admin/.gemini/antigravity/brain/280f6eb4-07d0-465d-8d17-c4435ebb8851/card2_sample_1766524688590.png', id: 2 }
    ];

    for (let sample of samples) {
        const { data: { text: malText } } = await workerMal.recognize(sample.path);
        const { data: { text: engText } } = await workerEng.recognize(sample.path);
        const result = intelligentParse(malText, engText, sample.id);

        console.log(`EXCEL_ROW_${sample.id}: | ${result.sNo} | ${result.epicNo} | ${result.name} | ${result.relation} | ${result.relativeName} | ${result.houseNo} | ${result.age} | ${result.gender} |`);
    }

    await workerMal.terminate();
    await workerEng.terminate();
}

runTest();
