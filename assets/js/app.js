pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PDF_SUFFIXES_4 = ["C", "D", "1_F1", "1_F2"];
const PDF_SUFFIXES_5 = ["B", "C", "D", "1_F1", "1_F2"];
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
    if (btn.dataset.tab === "qr") renderQrList();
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

  const mode = Number(document.getElementById("pdfMode").value); // 4 atau 5
  const activeSuffixes = mode === 5 ? PDF_SUFFIXES_5 : PDF_SUFFIXES_4;

  btn.disabled = true;
  try {
    status.textContent = "Membaca dokumen PDF...";
    bar.style.width = "0%";

    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) }).promise;
    const totalPages = pdf.numPages;

    if (totalPages % mode !== 0) {
      throw new Error(
        `Jumlah halaman (${totalPages}) tidak habis dibagi ${mode}. ` +
        `Pastikan mode "Susunan Halaman per NOP" sudah sesuai dengan isi PDF.`
      );
    }

    const totalGroups = totalPages / mode;
    const nops = getNopList();

    if (nops.length !== totalGroups) {
      throw new Error(
        `PDF berisi ${totalGroups} kelompok NOP (${totalPages} halaman ÷ ${mode}), ` +
        `tetapi daftar NOP di Tab 1 berisi ${nops.length} baris.`
      );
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

      for (let i = 0; i < mode; i++) {
        const pageNum = g * mode + i + 1;
        const baseName = `${nop}_${activeSuffixes[i]}`;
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
    a.download = mode === 5 ? "HASIL_ASISTENSI_LHPL_SPOP_LSPOP.zip" : "HASIL_SPOP_LSPOP_NOP.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);

    status.textContent = `SELESAI!\nMode: ${mode} halaman/NOP\n${totalGroups} kelompok NOP (${totalPages} halaman) berhasil dikemas ke ZIP.`;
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
    id: Date.now() + idx + Math.random(),
    file,
    nop: "",
    category: ""
  }));
  renderPhotoList();
});

function duplicatePhoto(id) {
  const index = uploadedPhotos.findIndex(p => p.id === id);
  if (index === -1) return;

  const source = uploadedPhotos[index];
  const copy = {
    id: Date.now() + Math.random(),
    file: source.file,
    nop: source.nop, // ikut menyalin NOP agar cepat diubah
    category: ""     // kategori dikosongkan agar tidak langsung duplikat
  };

  uploadedPhotos.splice(index + 1, 0, copy);
  renderPhotoList();
}

function deletePhoto(id) {
  uploadedPhotos = uploadedPhotos.filter(p => p.id !== id);
  renderPhotoList();
}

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
    card.dataset.id = photo.id;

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

    const actions = document.createElement("div");
    actions.className = "photo-actions";

    const dupBtn = document.createElement("button");
    dupBtn.type = "button";
    dupBtn.className = "action-btn";
    dupBtn.textContent = "Duplikat";
    dupBtn.addEventListener("click", () => duplicatePhoto(photo.id));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "action-btn danger";
    delBtn.textContent = "Hapus";
    delBtn.addEventListener("click", () => deletePhoto(photo.id));

    actions.append(dupBtn, delBtn);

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

    body.append(name, nopSel, catSel, result, actions);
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

  // Hitung frekuensi nama file untuk deteksi duplikat
  const nameCounts = {};
  uploadedPhotos.forEach(p => {
    if (p.nop && p.category) {
      const ext = p.file.name.split(".").pop().toLowerCase();
      const key = `${p.nop}_${p.category}.${ext}`.toLowerCase();
      nameCounts[key] = (nameCounts[key] || 0) + 1;
    }
  });

  let dupTotal = 0;
  uploadedPhotos.forEach(p => {
    const card = document.querySelector(`.photo-card[data-id="${p.id}"]`);
    if (!card) return;
    if (p.nop && p.category) {
      const ext = p.file.name.split(".").pop().toLowerCase();
      const key = `${p.nop}_${p.category}.${ext}`.toLowerCase();
      const isDup = nameCounts[key] > 1;
      card.classList.toggle("is-duplicate", isDup);
      if (isDup) dupTotal++;
    } else {
      card.classList.remove("is-duplicate");
    }
  });

  if (dupTotal > 0) {
    status.textContent = `PERINGATAN: Ada ${dupTotal} kartu foto yang namanya duplikat (ditandai bingkai merah).`;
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

// Pemisah Otomatis BUMI & BGN
const BUMI_SUFFIXES = ["_A", "_C", "_D", "_SELFIE", "_STIKER", "_UKUR"];
const BGN_SUFFIXES = ["_1_F1", "_1_F2", "_1_G"];

let splitQueue = { BUMI: [], BGN: [], LAINNYA: [] };

function classifyFileByName(filename) {
  const nameWithoutExt = filename.replace(/\.[^/.]+$/, "").toUpperCase();
  if (BGN_SUFFIXES.some(suffix => nameWithoutExt.endsWith(suffix))) return "BGN";
  if (BUMI_SUFFIXES.some(suffix => nameWithoutExt.endsWith(suffix))) return "BUMI";
  return "LAINNYA";
}

document.getElementById("splitFiles").addEventListener("change", e => {
  const files = Array.from(e.target.files);
  splitQueue = { BUMI: [], BGN: [], LAINNYA: [] };

  files.forEach(file => {
    const group = classifyFileByName(file.name);
    splitQueue[group].push(file);
  });

  document.getElementById("splitFileInfo").textContent = files.length
    ? `${files.length} file dipilih.`
    : "Belum ada file dipilih.";
  document.getElementById("countBumi").textContent = splitQueue.BUMI.length;
  document.getElementById("countBgn").textContent = splitQueue.BGN.length;

  const status = document.getElementById("splitStatus");
  const btn = document.getElementById("downloadSplitBtn");

  if (!files.length) {
    status.textContent = "Menunggu file yang akan dipisahkan...";
    btn.disabled = true;
    return;
  }

  let msg = `Siap dikemas: ${splitQueue.BUMI.length} file BUMI dan ${splitQueue.BGN.length} file BGN.`;
  if (splitQueue.LAINNYA.length > 0) {
    msg += ` (${splitQueue.LAINNYA.length} file tidak sesuai format dimasukkan ke folder LAINNYA).`;
  }
  status.textContent = msg;
  btn.disabled = false;
});

document.getElementById("downloadSplitBtn").addEventListener("click", async () => {
  const btn = document.getElementById("downloadSplitBtn");
  const status = document.getElementById("splitStatus");
  btn.disabled = true;

  try {
    const zip = new JSZip();
    const bumiFolder = zip.folder("BUMI");
    const bgnFolder = zip.folder("BGN");

    splitQueue.BUMI.forEach(file => bumiFolder.file(file.name, file));
    splitQueue.BGN.forEach(file => bgnFolder.file(file.name, file));

    if (splitQueue.LAINNYA.length > 0) {
      const otherFolder = zip.folder("LAINNYA");
      splitQueue.LAINNYA.forEach(file => otherFolder.file(file.name, file));
    }

    status.textContent = "Membuat file ZIP BUMI & BGN...";
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "HASIL_PISAH_BUMI_BGN.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = "Berhasil! ZIP dengan folder BUMI & BGN sudah diunduh.";
  } catch (err) {
    status.textContent = `Gagal membuat ZIP: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

// QR Generator (QuickChart)
function buildQrUrl(nop) {
  const officer = document.getElementById("qrOfficerName").value.trim();
  const size = document.getElementById("qrSize").value;
  const textPayload = officer ? `${nop}_${officer}` : nop;
  return `https://quickchart.io/qr?size=${size}&text=${encodeURIComponent(textPayload)}`;
}

function renderQrList() {
  const grid = document.getElementById("qrPreviewGrid");
  const nops = Array.from(new Set(getNopList()));
  const status = document.getElementById("qrStatus");
  const copyBtn = document.getElementById("copyQrLinksBtn");
  const dlBtn = document.getElementById("downloadQrZipBtn");
  const exampleEl = document.getElementById("qrExampleLink");
  const countEl = document.getElementById("qrTotalCount");

  countEl.textContent = nops.length;
  exampleEl.textContent = buildQrUrl(nops[0] || "317305000200700130");
  grid.innerHTML = "";

  if (!nops.length) {
    status.textContent = "Belum ada NOP. Masukkan daftar NOP di Tab 1 terlebih dahulu.";
    copyBtn.disabled = true;
    dlBtn.disabled = true;
    return;
  }

  status.textContent = `${nops.length} QR Code siap digunakan atau diunduh.`;
  copyBtn.disabled = false;
  dlBtn.disabled = false;

  nops.forEach(nop => {
    const url = buildQrUrl(nop);
    const card = document.createElement("div");
    card.className = "photo-card";
    card.style.textAlign = "center";
    card.style.padding = "14px";

    const img = document.createElement("img");
    img.src = url;
    img.alt = `QR ${nop}`;
    img.style.width = "160px";
    img.style.height = "160px";
    img.style.objectFit = "contain";
    img.style.margin = "0 auto 10px";
    img.style.background = "#ffffff";
    img.style.borderRadius = "8px";
    img.style.padding = "6px";

    const title = document.createElement("div");
    title.className = "photo-name";
    title.textContent = nop;

    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "photo-result";
    link.textContent = "Buka Gambar QR";
    link.style.display = "inline-block";
    link.style.marginTop = "4px";

    card.append(img, title, link);
    grid.append(card);
  });
}

document.getElementById("qrOfficerName").addEventListener("input", renderQrList);
document.getElementById("qrSize").addEventListener("change", renderQrList);

document.getElementById("copyQrLinksBtn").addEventListener("click", async () => {
  const nops = Array.from(new Set(getNopList()));
  const links = nops.map(buildQrUrl).join("\n");
  try {
    await navigator.clipboard.writeText(links);
    document.getElementById("qrStatus").textContent = `${nops.length} link QR berhasil disalin ke clipboard!`;
  } catch {
    alert("Gagal menyalin otomatis. Pastikan browser mengizinkan akses clipboard.");
  }
});

document.getElementById("downloadQrZipBtn").addEventListener("click", async () => {
  const nops = Array.from(new Set(getNopList()));
  const status = document.getElementById("qrStatus");
  const dlBtn = document.getElementById("downloadQrZipBtn");
  dlBtn.disabled = true;

  try {
    const zip = new JSZip();
    const folder = zip.folder("QR_NOP");

    for (let i = 0; i < nops.length; i++) {
      const nop = nops[i];
      status.textContent = `Mengunduh QR ${i + 1} / ${nops.length} (${nop})...`;
      const res = await fetch(buildQrUrl(nop));
      if (!res.ok) throw new Error(`Gagal mengambil QR untuk NOP ${nop}`);
      const blob = await res.blob();
      folder.file(`${nop}_QR.png`, blob);
    }

    status.textContent = "Mengemas ZIP QR...";
    const zipBlob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "HASIL_QR_NOP.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = `Berhasil! ${nops.length} gambar QR sudah diunduh dalam ZIP.`;
  } catch (err) {
    status.textContent = `Gagal membuat ZIP QR: ${err.message}`;
  } finally {
    dlBtn.disabled = false;
  }
});

// LHPL Template Editor
const lhplTextBindings = [
  ["lhplNop", "prevNop", "-"],
  ["lhplNamaOp", "prevNamaOp", "-"],
  ["lhplJmlBgn", "prevJmlBgn", "1"],
  ["lhplKel", "prevKel", "-"],
  ["lhplKec", "prevKec", "-"],
  ["lhplAlat", "prevAlat", "Distometer"],
  ["lhplSfm", "prevSfm", "Ferdinan Firdaus"],
  ["lhplSurveyor", "prevSurveyor", "Azman Sidi Habibie"]
];

lhplTextBindings.forEach(([inputId, previewId, fallback]) => {
  const el = document.getElementById(inputId);
  const prev = document.getElementById(previewId);
  if (!el || !prev) return;
  const sync = () => { prev.textContent = el.value.trim() || fallback; };
  el.addEventListener("input", sync);
  el.addEventListener("change", sync);
  sync();
});

// Pilihan coret otomatis (Preview HTML)
function bindLhplChoicePreview(selectId, previewId, options) {
  const el = document.getElementById(selectId);
  const prev = document.getElementById(previewId);
  if (!el || !prev) return;
  const sync = () => {
    prev.innerHTML = options
      .map(opt => (opt === el.value ? `<strong>${opt}</strong>` : `<del style="color:#555;">${opt}</del>`))
      .join(" / ");
  };
  el.addEventListener("change", sync);
  sync();
}

bindLhplChoicePreview("lhplLuasBumi", "prevLuasBumi", ["Sesuai", "Tidak Sesuai"]);
bindLhplChoicePreview("lhplLuasBgn", "prevLuasBgn", ["Sesuai", "Tidak Sesuai"]);
bindLhplChoicePreview("lhplStatus", "prevStatus", ["Pecah Bidang", "Gabung Bidang", "Bidang Baru", "Fasum", "Pembaharuan Informasi"]);
bindLhplChoicePreview("lhplPeruntukan", "prevPeruntukan", ["Komersial", "Non-Komersial"]);
bindLhplChoicePreview("lhplBuktiHak", "prevBuktiHak", ["Ya", "Tidak"]);

// Upload preview foto, peta & TTD opsional
function bindLhplImage(inputId, previewId) {
  const input = document.getElementById(inputId);
  const img = document.getElementById(previewId);
  if (!input || !img) return;
  input.addEventListener("change", e => {
    const file = e.target.files[0];
    if (!file) return;
    img.src = URL.createObjectURL(file);
    img.style.display = "block";
  });
}

bindLhplImage("lhplFotoDepan", "prevFotoDepan");
bindLhplImage("lhplFotoSamping", "prevFotoSamping");
bindLhplImage("lhplPetaSebelum", "prevPetaSebelum");
bindLhplImage("lhplPetaSesudah", "prevPetaSesudah");
bindLhplImage("lhplTtdSurveyor", "prevTtdSurveyor");

// QR Code otomatis di lembar LHPL
function updateLhplQr() {
  const nop = document.getElementById("lhplNop").value.trim().replace(/[.\-\s]/g, "");
  const surveyor = document.getElementById("lhplSurveyor").value.trim() || "AZMAN SIDI HABIBIE";
  const qrImg = document.getElementById("prevLhplQr");
  const qrText = document.getElementById("prevLhplQrText");

  if (!nop) {
    qrImg.style.visibility = "hidden";
    qrText.textContent = "Isi NOP untuk QR";
    return;
  }

  const payload = `${nop}_${surveyor.toUpperCase()}`;
  qrImg.src = `https://quickchart.io/qr?size=200&text=${encodeURIComponent(payload)}`;
  qrImg.style.visibility = "visible";
  qrText.textContent = nop;
}

document.getElementById("lhplNop").addEventListener("input", updateLhplQr);
document.getElementById("lhplSurveyor").addEventListener("input", updateLhplQr);
updateLhplQr();

// Cetak / Save PDF A4
document.getElementById("printLhplBtn").addEventListener("click", () => {
  window.print();
});

// Helper efek coret untuk Word (.docx)
function strikeText(text) {
  return text.split("").map(ch => ch + "\u0336").join("");
}

function formatChoiceWithStrike(options, selected) {
  return options
    .map(opt => (opt === selected ? opt : strikeText(opt)))
    .join(" / ");
}

// Update status saat template .docx dipilih
document.getElementById("lhplDocxTemplate").addEventListener("change", e => {
  const status = document.getElementById("docxStatus");
  const file = e.target.files[0];
  status.textContent = file
    ? `Template siap: ${file.name}`
    : "Belum ada template .docx dipilih.";
});

// Generator Word (.docx)
document.getElementById("generateDocxBtn").addEventListener("click", async () => {
  const fileInput = document.getElementById("lhplDocxTemplate");
  const status = document.getElementById("docxStatus");
  const btn = document.getElementById("generateDocxBtn");

  if (!fileInput.files.length) {
    alert("Silakan upload file template LHPL (.docx) terlebih dahulu.");
    return;
  }

  if (typeof PizZip === "undefined" || typeof window.docxtemplater === "undefined") {
    const msg = "Library PizZip atau Docxtemplater belum termuat. Cek koneksi internet atau script di <head> index.html.";
    status.textContent = msg;
    alert(msg);
    return;
  }

  btn.disabled = true;
  status.textContent = "Memproses template Word (.docx)...";

  try {
    const buffer = await fileInput.files[0].arrayBuffer();
    const zip = new PizZip(buffer);
    const doc = new window.docxtemplater(zip, { paragraphLoop: true, linebreaks: true });

    const nopClean = document.getElementById("lhplNop").value.trim().replace(/[.\-\s]/g, "") || "NOP";

    doc.render({
      NOP: document.getElementById("lhplNop").value.trim() || "-",
      NAMA_OP: document.getElementById("lhplNamaOp").value.trim() || "-",
      JML_BGN: document.getElementById("lhplJmlBgn").value.trim() || "1",
      KELURAHAN: document.getElementById("lhplKel").value.trim() || "-",
      KECAMATAN: document.getElementById("lhplKec").value.trim() || "-",
      LUAS_BUMI: formatChoiceWithStrike(["Sesuai", "Tidak Sesuai"], document.getElementById("lhplLuasBumi").value),
      LUAS_BGN: formatChoiceWithStrike(["Sesuai", "Tidak Sesuai"], document.getElementById("lhplLuasBgn").value),
      STATUS: formatChoiceWithStrike(["Pecah Bidang", "Gabung Bidang", "Bidang Baru", "Fasum", "Pembaharuan Informasi"], document.getElementById("lhplStatus").value),
      ALAT: document.getElementById("lhplAlat").value.trim() || "Distometer",
      PERUNTUKAN: formatChoiceWithStrike(["Komersial", "Non-Komersial"], document.getElementById("lhplPeruntukan").value),
      BUKTI_HAK: formatChoiceWithStrike(["Ya", "Tidak"], document.getElementById("lhplBuktiHak").value),
      SFM: document.getElementById("lhplSfm").value.trim() || "Ferdinan Firdaus",
      SURVEYOR: document.getElementById("lhplSurveyor").value.trim() || "Azman Sidi Habibie"
    });

    const out = doc.getZip().generate({
      type: "blob",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });

    const url = URL.createObjectURL(out);
    const a = document.createElement("a");
    a.href = url;
    a.download = `LHPL_${nopClean}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status.textContent = `Berhasil! File LHPL_${nopClean}.docx telah diunduh.`;
  } catch (err) {
    console.error(err);
    status.textContent = `Gagal memproses template: ${err.message}`;
    alert(`Gagal memproses template:\n${err.message}`);
  } finally {
    btn.disabled = false;
  }
});