const fs = require('fs');
const pdf = require('pdf-parse');

const pdfPath = 'd:\\my work\\pdfconvator\\2025-EROLLGEN-S11-86-FinalRoll-Revision1-MAL-1-WI_removed.pdf';

let dataBuffer = fs.readFileSync(pdfPath);

pdf(dataBuffer).then(function (data) {
    // pdf-parse doesn't easily split by page in the default text output, 
    // but often pages are separated by common headers or numbering.
    // We can try to find the start of Page 3.
    console.log(data.text);
}).catch(err => {
    console.error(err);
});
