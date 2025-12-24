const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '60mb' }));

const SAMPLES_DIR = path.join(__dirname, 'cropped_samples');
if (!fs.existsSync(SAMPLES_DIR)) fs.mkdirSync(SAMPLES_DIR);

// Temporary endpoint to save cropped images
app.post('/api/save-crops', async (req, res) => {
    const { images, pageNo } = req.body;
    if (!images || !Array.isArray(images)) return res.status(400).send('No images');

    console.log(`Saving ${images.length} cropped images from Page ${pageNo}...`);

    // Save first 5 cards as samples
    for (let i = 0; i < Math.min(5, images.length); i++) {
        const base64Data = images[i].replace(/^data:image\/\w+;base64,/, "");
        const buffer = Buffer.from(base64Data, 'base64');
        const filename = `page${pageNo}_card${i + 1}.png`;
        fs.writeFileSync(path.join(SAMPLES_DIR, filename), buffer);
        console.log(`Saved: ${filename}`);
    }

    res.json({ saved: Math.min(5, images.length), directory: SAMPLES_DIR });
});

app.listen(3001, () => console.log('Crop saver running on http://localhost:3001'));
