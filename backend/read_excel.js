const xlsx = require('xlsx');
const path = 'd:\\my work\\pdfconvator\\backend\\outputs\\voters_1766500927693.xlsx';
const workbook = xlsx.readFile(path);
const sheetName = workbook.SheetNames[0];
const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);
console.log(JSON.stringify(data.slice(0, 100), null, 2));
