const { createWorker } = require('tesseract.js');
const { PNG } = require('pngjs');
const fs = require('fs');

async function verifyMultiStage(imagePath) {
    console.log(`\n--- Verification: ${imagePath} ---`);
    const workerEng = await createWorker('eng');
    const workerMal = await createWorker('eng+mal');

    const buffer = fs.readFileSync(imagePath);
    const png = PNG.sync.read(buffer);

    // 1. Stage 1: EPIC HUNTER (Top Right 40% of width, Top 25% of height)
    // In my screenshots, the card is in the middle, so let's just scan the whole top half in English
    const { data: { text: engText } } = await workerEng.recognize(imagePath);
    console.log(`ENG_PASS_RAW:\n${engText.substring(0, 500)}...`);

    const epicMatch = engText.match(/[A-Z]{3}[0-9]{7}/);
    console.log(`EPIC_FOUND: ${epicMatch ? epicMatch[0] : 'None'}`);

    // 2. Stage 2: MALAYALAM PASS
    const { data: { text: malText } } = await workerMal.recognize(imagePath);
    console.log(`MAL_PASS_RAW (First 200 chars):\n${malText.substring(0, 200)}...`);

    await workerEng.terminate();
    await workerMal.terminate();
}

async function run() {
    const p1 = 'C:/Users/Admin/.gemini/antigravity/brain/280f6eb4-07d0-465d-8d17-c4435ebb8851/card1_sample_1766524709858.png';
    const p2 = 'C:/Users/Admin/.gemini/antigravity/brain/280f6eb4-07d0-465d-8d17-c4435ebb8851/card2_sample_1766524688590.png';
    await verifyMultiStage(p1);
    await verifyMultiStage(p2);
}

run();
