
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Busboy from "busboy";

// ============================================
// CONFIGURATION
// ============================================

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

const HOST = "127.0.0.1";
const PORT = 3030;

const MAX_FILE_SIZE = 100 * 1024 * 1024;

const STORAGE_BASE_URL =
  "https://raw.githubusercontent.com/warsaftharith/music-storage/main";

const PATHS = {
  tracks: path.join(ROOT, "data/tracks.json"),
  artists: path.join(ROOT, "data/artists.json"),
  albums: path.join(ROOT, "data/albums.json"),

  music: path.join(ROOT, "music"),
  artistsFolder: path.join(ROOT, "artists"),
  albumsFolder: path.join(ROOT, "albums"),

  backups: path.join(ROOT, "developer/backups"),
};

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

// ============================================
// RESPONSE
// ============================================

function sendJSON(req, res, status, data) {
  if (res.writableEnded) return;

  const origin = req.headers.origin;

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] =
      "GET, POST, PUT, DELETE, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }

  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

// ============================================
// JSON MANAGEMENT
// ============================================

async function readJSON(filePath) {
  const content = await fs.readFile(filePath, "utf8");
  const data = JSON.parse(content);

  if (!Array.isArray(data)) {
    throw new Error(
      `Format data tidak valid: ${path.basename(filePath)}`
    );
  }

  return data;
}

async function writeJSON(filePath, data) {
  const temporaryPath = `${filePath}.tmp`;

  await fs.writeFile(
    temporaryPath,
    JSON.stringify(data, null, 2) + "\n",
    "utf8"
  );

  await fs.rename(temporaryPath, filePath);
}

async function readLibrary() {
  const [tracks, artists, albums] = await Promise.all([
    readJSON(PATHS.tracks),
    readJSON(PATHS.artists),
    readJSON(PATHS.albums),
  ]);

  return {
    tracks,
    artists,
    albums,
  };
}

// ============================================
// HELPER FUNCTIONS
// ============================================

function safeName(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "file";
}

function uniqueId(base, items) {
  let id = base;
  let counter = 2;

  while (items.some((item) => String(item.id) === id)) {
    id = `${base}-${counter}`;
    counter++;
  }

  return id;
}

function encodeStoragePath(folder, filename) {
  return `${STORAGE_BASE_URL}/${folder}/${encodeURIComponent(filename)}`;
}

async function uniqueFileName(directory, originalName) {
  const extension = path.extname(originalName).toLowerCase();

  const base = safeName(
    path.basename(originalName, extension)
  );

  let filename = `${base}${extension}`;
  let counter = 2;

  while (
    await fs.access(path.join(directory, filename)).then(
      () => true,
      () => false
    )
  ) {
    filename = `${base}-${counter}${extension}`;
    counter++;
  }

  return filename;
}

// ============================================
// MULTIPART UPLOAD
// ============================================

function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    let parser;

    try {
      parser = Busboy({
        headers: req.headers,
        limits: {
          fileSize: MAX_FILE_SIZE,
          files: 3,
          fields: 20,
          parts: 25,
        },
      });
    } catch (error) {
      reject(error);
      return;
    }

    const fields = {};
    const files = {};
    const pendingFiles = [];

    let failed = false;

    function fail(error) {
      if (failed) return;

      failed = true;
      reject(error);
    }

    parser.on("field", (name, value) => {
      fields[name] = value;
    });

    parser.on("file", (name, stream, info) => {
      const chunks = [];
      let size = 0;

      const task = new Promise((resolveFile, rejectFile) => {
        stream.on("data", (chunk) => {
          size += chunk.length;
          chunks.push(chunk);
        });

        stream.on("limit", () => {
          rejectFile(
            new Error(`${info.filename} melebihi batas 100 MB.`)
          );
        });

        stream.on("end", () => {
          if (stream.truncated) {
            rejectFile(new Error("File terlalu besar."));
            return;
          }

          if (files[name]) {
            rejectFile(
              new Error(`File ${name} dikirim lebih dari sekali.`)
            );
            return;
          }

          files[name] = {
            name: info.filename,
            mimeType: info.mimeType,
            data: Buffer.concat(chunks, size),
          };

          resolveFile();
        });

        stream.on("error", rejectFile);
      });

      pendingFiles.push(task);
    });

    parser.on("filesLimit", () => {
      fail(new Error("Maksimal 3 file dalam satu upload."));
    });

    parser.on("fieldsLimit", () => {
      fail(new Error("Informasi form terlalu banyak."));
    });

    parser.on("partsLimit", () => {
      fail(new Error("Jumlah bagian upload terlalu banyak."));
    });

    parser.on("error", fail);
    req.on("error", fail);

    parser.on("finish", async () => {
      try {
        await Promise.all(pendingFiles);

        if (failed) return;

        failed = true;
        resolve({ fields, files });
      } catch (error) {
        fail(error);
      }
    });

    req.pipe(parser);
  });
}

// ============================================
// FILE MANAGEMENT
// ============================================

async function saveUploadedFile(file, type) {
  const config = {
    music: {
      directory: PATHS.music,
      extensions: [".mp3"],
      folder: "music",
    },

    artist: {
      directory: PATHS.artistsFolder,
      extensions: [".jpg", ".jpeg", ".png", ".webp"],
      folder: "artists",
    },

    album: {
      directory: PATHS.albumsFolder,
      extensions: [".jpg", ".jpeg", ".png", ".webp"],
      folder: "albums",
    },
  };

  const selected = config[type];

  if (!selected) {
    throw new Error("Jenis file tidak dikenali.");
  }

  const extension = path.extname(file.name).toLowerCase();

  if (!selected.extensions.includes(extension)) {
    throw new Error(`Format file tidak didukung: ${extension}`);
  }

  if (!file.data || file.data.length === 0) {
    throw new Error("File kosong.");
  }

  await fs.mkdir(selected.directory, { recursive: true });

  const filename = await uniqueFileName(
    selected.directory,
    file.name
  );

  const absolutePath = path.join(
    selected.directory,
    filename
  );

  await fs.writeFile(absolutePath, file.data, {
    flag: "wx",
  });

  return {
    filename,
    absolutePath,
    url: encodeStoragePath(selected.folder, filename),
  };
}

// ============================================
// BACKUP MANAGEMENT
// ============================================

async function backupLibrary() {
  await fs.mkdir(PATHS.backups, { recursive: true });

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const backup = {};

  const files = {
    tracks: PATHS.tracks,
    artists: PATHS.artists,
    albums: PATHS.albums,
  };

  for (const [key, filePath] of Object.entries(files)) {
    const destination = path.join(
      PATHS.backups,
      `${timestamp}-${key}.json`
    );

    await fs.copyFile(filePath, destination);

    backup[key] = destination;
  }

  return backup;
}

async function restoreBackup(backup) {
  const files = {
    tracks: PATHS.tracks,
    artists: PATHS.artists,
    albums: PATHS.albums,
  };

  for (const [key, filePath] of Object.entries(files)) {
    await fs.copyFile(backup[key], filePath);
  }
}

// ============================================
// UPLOAD TRACK
// ============================================

async function handleUpload(req, res) {
  const uploadedFiles = [];

  let backup = null;
  let dataChanged = false;

  try {
    const { fields, files } = await parseMultipart(req);

    const title = fields.title?.trim();
    const albumTitle = fields.album?.trim();
    const artistId = fields.artistId?.trim();
    const newArtist = fields.newArtist === "true";
    const artistName = fields.artistName?.trim();
    const artistBio =
      fields.artistBio?.trim() || "Music artist.";
    const albumId = fields.albumId?.trim();

    if (!title || !albumTitle) {
      throw new Error("Judul lagu dan album wajib diisi.");
    }

    if (!files.music) {
      throw new Error("File MP3 wajib diunggah.");
    }

    if (newArtist && (!artistName || !files.artistImage)) {
      throw new Error(
        "Artis baru membutuhkan nama dan foto."
      );
    }

    if (!newArtist && !artistId) {
      throw new Error("Pilih artis terlebih dahulu.");
    }

    const library = await readLibrary();

    const { tracks, artists, albums } = library;

    // Pilih atau buat artis.
    let selectedArtist;

    if (newArtist) {
      const id = safeName(artistName);

      if (artists.some((artist) => artist.id === id)) {
        throw new Error(
          "Artis sudah terdaftar. Pilih artis yang ada."
        );
      }

      selectedArtist = {
        id,
        name: artistName,
        bio: artistBio,
      };
    } else {
      selectedArtist = artists.find(
        (artist) => artist.id === artistId
      );

      if (!selectedArtist) {
        throw new Error("Artis tidak ditemukan.");
      }
    }

    // Pilih album yang sudah ada.
    let selectedAlbum = albumId
      ? albums.find((album) => album.id === albumId)
      : null;

    if (albumId && !selectedAlbum) {
      throw new Error("Album yang dipilih tidak ditemukan.");
    }

    if (
      selectedAlbum &&
      selectedAlbum.artist !== selectedArtist.name
    ) {
      throw new Error(
        "Album tersebut bukan milik artis yang dipilih."
      );
    }

    // Simpan MP3.
    const music = await saveUploadedFile(
      files.music,
      "music"
    );

    uploadedFiles.push(music.absolutePath);

    // Simpan cover jika album baru.
    let coverUrl = selectedAlbum?.cover || "";

    if (!selectedAlbum) {
      if (!files.cover) {
        throw new Error(
          "Cover album wajib diunggah untuk album baru."
        );
      }

      const cover = await saveUploadedFile(
        files.cover,
        "album"
      );

      uploadedFiles.push(cover.absolutePath);

      coverUrl = cover.url;

      selectedAlbum = {
        id: uniqueId(safeName(albumTitle), albums),
        title: albumTitle,
        artist: selectedArtist.name,
        cover: coverUrl,
      };

      albums.push(selectedAlbum);
    }

    // Simpan foto artis baru.
    if (newArtist) {
      const artistImage = await saveUploadedFile(
        files.artistImage,
        "artist"
      );

      uploadedFiles.push(artistImage.absolutePath);

      artists.push({
        ...selectedArtist,
        image: artistImage.url,
      });
    }

    // Buat data lagu.
    const newTrack = {
      id: uniqueId(
        `storage-${safeName(selectedArtist.name)}-${safeName(title)}`,
        tracks
      ),
      title,
      artist: selectedArtist.name,
      artistIds: [selectedArtist.id],
      album: selectedAlbum.title,
      cover: coverUrl,
      src: music.url,
    };

    tracks.push(newTrack);

    // Backup sebelum mengubah JSON.
    backup = await backupLibrary();

    await writeJSON(PATHS.tracks, tracks);
    dataChanged = true;

    await writeJSON(PATHS.artists, artists);
    await writeJSON(PATHS.albums, albums);

    return sendJSON(req, res, 200, {
      success: true,
      message: "Lagu berhasil ditambahkan.",
      track: newTrack,
      artist: selectedArtist,
      album: selectedAlbum,
      totals: {
        tracks: tracks.length,
        artists: artists.length,
        albums: albums.length,
      },
    });
  } catch (error) {
    console.error("Upload error:", error);

    if (dataChanged && backup) {
      await restoreBackup(backup).catch((restoreError) => {
        console.error("Backup restore error:", restoreError);
      });
    }

    await Promise.allSettled(
      uploadedFiles.map((file) => fs.unlink(file))
    );

    return sendJSON(req, res, 400, {
      success: false,
      error: error.message || "Upload gagal.",
    });
  }
}

// ============================================
// API ROUTER
// ============================================

async function handleRequest(req, res) {
  const origin = req.headers.origin;

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return sendJSON(req, res, 403, {
      success: false,
      error: "Origin tidak diizinkan.",
    });
  }

  if (req.method === "OPTIONS") {
    return sendJSON(req, res, 204, {});
  }

  // HEALTH CHECK
  if (
    req.method === "GET" &&
    req.url === "/api/health"
  ) {
    return sendJSON(req, res, 200, {
      success: true,
      message: "Music Storage Manager is running.",
    });
  }

  // READ LIBRARY
  if (
    req.method === "GET" &&
    req.url === "/api/library"
  ) {
    try {
      const library = await readLibrary();

      return sendJSON(req, res, 200, {
        success: true,
        ...library,
        totals: {
          tracks: library.tracks.length,
          artists: library.artists.length,
          albums: library.albums.length,
        },
      });
    } catch (error) {
      return sendJSON(req, res, 500, {
        success: false,
        error: error.message || "Gagal membaca library.",
      });
    }
  }

  // UPLOAD TRACK
  if (
    req.method === "POST" &&
    req.url === "/api/upload"
  ) {
    if (
      !req.headers["content-type"]?.includes(
        "multipart/form-data"
      )
    ) {
      return sendJSON(req, res, 415, {
        success: false,
        error: "Request harus menggunakan multipart/form-data.",
      });
    }

    return handleUpload(req, res);
  }

  // NOT FOUND
  return sendJSON(req, res, 404, {
    success: false,
    error: "Endpoint tidak ditemukan.",
  });
}

// ============================================
// SERVER
// ============================================

const server = http.createServer((req, res) => {
  const remoteAddress = req.socket.remoteAddress;

  if (
    remoteAddress !== "127.0.0.1" &&
    remoteAddress !== "::1" &&
    remoteAddress !== "::ffff:127.0.0.1"
  ) {
    return sendJSON(req, res, 403, {
      success: false,
      error: "Localhost only.",
    });
  }

  handleRequest(req, res).catch((error) => {
    console.error("Server error:", error);

    if (!res.headersSent) {
      sendJSON(req, res, 500, {
        success: false,
        error: "Terjadi kesalahan pada server.",
      });
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log("-----------------------------------");
  console.log("Music Storage Manager");
  console.log(`Server: http://${HOST}:${PORT}`);
  console.log("-----------------------------------");
});
