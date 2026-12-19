pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PDF_SUFFIXES = ["C", "D", "1_F1", "1_F2"];
const PHOTO_CATEGORIES = [
  { label: "Bangunan Tampak Depan (A)", suffix: "A" },
  { label: "Bangunan Tampak Samping (1_G)", suffix: "1_G" },
  { label: "Foto Selfie dengan Bangunan", suffix: "SELFIE" },
  { label: "Foto Pengukuran Bangunan", suffix: "UKUR" },
  { label: "Foto Stiker Informasi NOP", suffix: "STIKER" }
];

let uploadedPhotos = [];

// Theme toggle
document.getElementById("themeToggle").addEventListener("click", () => {
  const html = document.documentElement;
  html.dataset.theme = html.dataset.theme === "dark" ? "light" : "dark";
});

// Tab navigation
document.querySelectorAll(".pill-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pill-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "photo") renderPhotoList();
  });
});

function sanitizeNop(raw) {
  const strip = document.getElementById("stripPunctuation").checked;
  let val = raw.trim();
  if (strip) val = val.replace(/[.\-\s]/g, "");
  return val.replace(/[\\/:*?"<>|]/g, "_");
}

function getNopList() {
  return document.getElementById("nopList").value
    .split(/\r?\n/)
    .map(sanitizeNop)
    .filter(Boolean);
}

function updateNopSummary() {
  const nops = getNopList();
  const unique = new Set(nops);
  const dupCount = nops.length - unique.size;

  document.getElementById("nopCount").textContent = unique.size;
  document.getElementById("nopDupCount").textContent = dupCount;

  const status = document.getElementById("nopStatus");
  if (!nops.length) {
    status.textContent = "Belum ada NOP yang dimasukkan.";
  } else if (dupCount > 0) {
    status.textContent = `Peringatan: Ditemukan ${dupCount} NOP duplikat.`;
  } else {
    status.textContent = `${unique.size} NOP valid (${unique.size * 4} halaman PDF diharapkan).`;
  }
}

document.getElementById("nopList").addEventListener("input", updateNopSummary);
document.getElementById("stripPunctuation").addEventListener("change", updateNopSummary);

// PDF Converter
document.getElementById("pdfFile").addEventListener("change", e => {
  const file = e.target.files[0];
  document.getElementById("pdfFileInfo").textContent = file
    ? `${file.name} — ${(file.size / 1024 / 1024).toFixed(2)} MB`
    : "Belum ada file dipilih.";
});

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Gagal mengonversi halaman ke JPG."));
    }, "image/jpeg", quality);
  });
}

document.getElementById("processPdfBtn").addEventListener("click", async () => {
  const file = document.getElementById("pdfFile").files[0];
  const btn = document.getElementById("processPdfBtn");
  const status = document.getElementById("pdfStatus");
  const bar = document.getElementById("pdfProgressBar");

  if (!file) {
    alert("Silakan pilih file PDF terlebih dahulu.");
    return;
  }

  btn.disabled = true;
  try {
    status.textContent = "Membaca dokumen PDF...";
    bar.style.width = "0%";

    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) }).promise;
    const totalPages = pdf.numPages;

    if (totalPages % 4 !== 0) {
      throw new Error(`Jumlah halaman (${totalPages}) tidak habis dibagi 4.`);
    }

    const totalGroups = totalPages / 4;
    const nops = getNopList();

    if (nops.length !== totalGroups) {
      throw new Error(`PDF berisi ${totalGroups} kelompok NOP (${totalPages} halaman), tetapi daftar NOP berisi ${nops.length} baris.`);
    }
    if (new Set(nops).size !== nops.length) {
      throw new Error("Terdapat NOP duplikat di Tab 1.");
    }

    const outputType = document.getElementById("pdfOutputType").value;
    const scale = Number(document.getElementById("pdfScale").value);
    const zip = new JSZip();
    const sourcePdf = outputType === "both" ? await PDFLib.PDFDocument.load(buffer) : null;

    let done = 0;
    for (let g = 0; g < totalGroups; g++) {
      const nop = nops[g];
      const folder = zip.folder(nop);

      for (let i = 0; i < 4; i++) {
        const pageNum = g * 4 + i + 1;
        const baseName = `${nop}_${PDF_SUFFIXES[i]}`;
        status.textContent = `Memproses ${baseName}\nHalaman ${pageNum} / ${totalPages}`;

        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        await page.render({
          canvasContext: canvas.getContext("2d", { alpha: false }),
          viewport
        }).promise;

        folder.file(`${baseName}.jpg`, await canvasToBlob(canvas, 0.92));

        if (sourcePdf) {
          const singlePdf = await PDFLib.PDFDocument.create();
          const [copied] = await singlePdf.copyPages(sourcePdf, [pageNum - 1]);
          singlePdf.addPage(copied);
          folder.file(`${baseName}.pdf`, await singlePdf.save());
        }

        canvas.width = 0;
        canvas.height = 0;
        done++;
        bar.style.width = `${Math.round((done / totalPages) * 100)}%`;
      }
    }

    status.textContent = "Membuat file ZIP...";
    const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 4 } });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "HASIL_SPOP_LSPOP_NOP.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);

    status.textContent = `SELESAI!\n${totalGroups} kelompok NOP (${totalPages} halaman) berhasil dikemas ke ZIP.`;
  } catch (err) {
    status.textContent = `GAGAL: ${err.message}`;
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
});

// Photo Renamer
document.getElementById("photoFiles").addEventListener("change", e => {
  uploadedPhotos = Array.from(e.target.files).map((file, idx) => ({
    id: idx,
    file,
    nop: "",
    category: ""
  }));
  renderPhotoList();
});

function renderPhotoList() {
  const container = document.getElementById("photoList");
  const nops = Array.from(new Set(getNopList()));
  container.innerHTML = "";

  if (!uploadedPhotos.length) {
    updatePhotoStatus();
    return;
  }

  uploadedPhotos.forEach(photo => {
    const card = document.createElement("div");
    card.className = "photo-card";

    const img = document.createElement("img");
    img.src = URL.createObjectURL(photo.file);

    const body = document.createElement("div");
    body.className = "photo-card-body";

    const name = document.createElement("div");
    name.className = "photo-name";
    name.textContent = photo.file.name;

    const nopSel = document.createElement("select");
    nopSel.add(new Option("Pilih NOP", ""));
    nops.forEach(n => nopSel.add(new Option(n, n)));
    nopSel.value = photo.nop;

    const catSel = document.createElement("select");
    catSel.add(new Option("Pilih kategori foto", ""));
    PHOTO_CATEGORIES.forEach(c => catSel.add(new Option(c.label, c.suffix)));
    catSel.value = photo.category;

    const result = document.createElement("div");
    result.className = "photo-result";

    function sync() {
      const ext = photo.file.name.split(".").pop().toLowerCase();
      result.textContent = photo.nop && photo.category
        ? `${photo.nop}_${photo.category}.${ext}`
        : "Belum lengkap";
      updatePhotoStatus();
    }

    nopSel.addEventListener("change", e => {
      photo.nop = e.target.value;
      sync();
    });

    catSel.addEventListener("change", e => {
      photo.category = e.target.value;
      sync();
    });

    body.append(name, nopSel, catSel, result);
    card.append(img, body);
    container.append(card);
    sync();
  });
}

function updatePhotoStatus() {
  const status = document.getElementById("photoStatus");
  const btn = document.getElementById("downloadPhotosBtn");

  if (!uploadedPhotos.length) {
    status.textContent = "Belum ada foto yang diunggah.";
    btn.disabled = true;
    return;
  }

  const incomplete = uploadedPhotos.filter(p => !p.nop || !p.category).length;
  const names = uploadedPhotos
    .filter(p => p.nop && p.category)
    .map(p => `${p.nop}_${p.category}.${p.file.name.split(".").pop().toLowerCase()}`.toLowerCase());
  const hasDup = new Set(names).size !== names.length;

  if (hasDup) {
    status.textContent = "PERINGATAN: Ada nama file foto yang duplikat.";
    btn.disabled = true;
  } else if (incomplete > 0) {
    status.textContent = `${incomplete} dari ${uploadedPhotos.length} foto belum dipilih NOP atau kategorinya.`;
    btn.disabled = true;
  } else {
    status.textContent = `${uploadedPhotos.length} foto siap diunduh tanpa duplikat.`;
    btn.disabled = false;
  }
}

document.getElementById("downloadPhotosBtn").addEventListener("click", async () => {
  const btn = document.getElementById("downloadPhotosBtn");
  const status = document.getElementById("photoStatus");
  btn.disabled = true;

  try {
    const zip = new JSZip();
    for (const p of uploadedPhotos) {
      const ext = p.file.name.split(".").pop().toLowerCase();
      zip.folder(p.nop).file(`${p.nop}_${p.category}.${ext}`, p.file);
    }
    status.textContent = "Membuat ZIP foto...";
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "HASIL_FOTO_LAPANGAN_NOP.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = "Berhasil! ZIP foto sudah diunduh.";
  } catch (err) {
    status.textContent = `Gagal membuat ZIP: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});