const fs = require('fs');
const { PDFDocument, PDFName } = require('pdf-lib');
const zlib = require('zlib');
const axios = require('axios'); // We might not need this if we import the function, but for now let's just use the logic directly or call the API.
// Actually, let's just define a simple test that calls the internal logic if possible, 
// OR simpler: A script that parses a specific PDF entirely and prints the stats.

const pdfPath = 'd:/my work/pdfconvator/2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

// Reuse logic from index.js (Stub) or just run the server and hit it?
// Let's run the server and hit it to verify the FULL pipeline.
console.log("To verify:");
console.log("1. Start Server: node backend/index.js");
console.log("2. Run this script: node backend/verify_extraction.js");

const FormData = require('form-data');

async function runTest() {
    try {
        const form = new FormData();
        form.append('file', fs.createReadStream(pdfPath));

        console.log("Sending PDF to backend for verification...");
        const res = await axios.post('http://localhost:3000/api/convert?format=json', form, {
            headers: form.getHeaders(),
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        });

        const data = res.data;
        console.log(`Received ${data.length} records.`);

        let validEpic = 0;
        let validAge = 0;
        let validGender = 0;

        data.forEach(d => {
            if (d.epicNo !== 'INVALID_EPIC' && d.epicNo !== 'Not Found' && d.epicNo.length === 10) validEpic++;
            if (d.age !== 'INVALID' && d.age !== '') validAge++;
            if (d.gender === 'Male' || d.gender === 'Female') validGender++;
        });

        console.log("--- STATS ---");
        console.log(`EPIC Validity: ${validEpic}/${data.length} (${(validEpic / data.length * 100).toFixed(1)}%)`);
        console.log(`Age Validity: ${validAge}/${data.length} (${(validAge / data.length * 100).toFixed(1)}%)`);
        console.log(`Gender Validity: ${validGender}/${data.length} (${(validGender / data.length * 100).toFixed(1)}%)`);

    } catch (e) {
        console.error("Verification Failed:", e.message);
    }
}

runTest();
