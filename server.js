const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { Storage } = require("@google-cloud/storage");

const app = express();

const PORT = process.env.PORT || 8080;
const BUCKET_NAME = process.env.BUCKET_NAME || "kurasu-ai-shelter";
const CSV_BLOB_NAME = process.env.CSV_BLOB_NAME || "delivery_data.csv";
const CSV_HEADER = "timestamp,date,time,phone_number";

const storage = new Storage();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: false }));
app.use("/static", express.static(path.join(__dirname, "public")));

const TIME_SLOTS = [
  { key: "none", label: "指定なし" },
  { key: "morning", label: "午前中(8時〜12時)" },
  { key: "12-14", label: "12時〜14時" },
  { key: "14-16", label: "14時〜16時" },
  { key: "16-18", label: "16時〜18時" },
  { key: "18-20", label: "18時〜20時" },
  { key: "19-21", label: "19時〜21時" },
];

const FAKE_NAMES = ["山田 太郎", "佐藤 花子", "鈴木 一郎", "田中 美咲", "高橋 健太"];
const FAKE_ADDRESSES = [
  "東京都千代田区丸の内1丁目1番1号",
  "大阪府大阪市北区梅田2丁目2番2号",
  "神奈川県横浜市西区みなとみらい3丁目3番3号",
  "愛知県名古屋市中区栄4丁目4番4号",
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function generateShipmentId() {
  return crypto.randomInt(0, 1e12).toString().padStart(12, "0");
}

function generateToken() {
  return crypto.randomBytes(16).toString("hex");
}

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function appendRowToCsv(row) {
  const bucket = storage.bucket(BUCKET_NAME);
  const file = bucket.file(CSV_BLOB_NAME);
  const line = row.map(csvEscape).join(",") + "\n";

  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let existing = "";
    let generation = 0;

    try {
      const [metadata] = await file.getMetadata();
      generation = Number(metadata.generation);
      const [contents] = await file.download();
      existing = contents.toString("utf8");
      if (!existing.endsWith("\n") && existing.length > 0) {
        existing += "\n";
      }
    } catch (err) {
      if (err.code === 404) {
        existing = CSV_HEADER + "\n";
        generation = 0;
      } else {
        throw err;
      }
    }

    const newContents = existing + line;

    try {
      await file.save(newContents, {
        contentType: "text/csv",
        preconditionOpts: { ifGenerationMatch: generation },
      });
      return;
    } catch (err) {
      if (err.code === 412) {
        continue;
      }
      throw err;
    }
  }

  throw new Error("Failed to append row to CSV after several retries");
}

app.get("/", (req, res) => {
  res.render("step1", {
    token: generateToken(),
    shipmentId: generateShipmentId(),
  });
});

app.post("/confirm", (req, res) => {
  const requestNumber = (req.body.request_number || "").trim() || generateShipmentId();

  const now = new Date();
  const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const minDate = new Date(todayUTC);
  minDate.setUTCDate(minDate.getUTCDate() + 1);
  const maxDate = new Date(todayUTC);
  maxDate.setUTCDate(maxDate.getUTCDate() + 14);

  res.render("step2", {
    token: generateToken(),
    shipmentId: requestNumber,
    recipientName: pick(FAKE_NAMES),
    recipientAddress: pick(FAKE_ADDRESSES),
    minDate: formatDate(minDate),
    maxDate: formatDate(maxDate),
    defaultDate: formatDate(minDate),
    timeSlots: TIME_SLOTS,
  });
});

app.post("/submit", async (req, res, next) => {
  try {
    const date = (req.body.delivery_date || "").trim();
    const timeKey = (req.body.delivery_time || "").trim();
    const phone = (req.body.phone_number || "").trim();

    const timeSlot = TIME_SLOTS.find((t) => t.key === timeKey);
    const timeLabel = timeSlot ? timeSlot.label : timeKey;
    const timestamp = new Date().toISOString();

    await appendRowToCsv([timestamp, date, timeLabel, phone]);

    res.render("complete", { date, timeLabel, phone });
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render("error");
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
