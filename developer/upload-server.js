
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Busboy from "busboy";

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
  tracks: path.join(ROOT, "data", "tracks.json"),
  artists: path.join(ROOT, "data", "artists.json"),
  albums: path.join(ROOT, "data", "albums.json"),
  music: path.join(ROOT, "music"),
  artistImages: path.join(ROOT, "artists"),
  albumImages: path.join(ROOT, "albums"),
  backups: path.join(ROOT, "developer", "backups"),
};

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const IMAGE_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
]);

function sendJSON(response, status, data, origin = "") {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin":
      origin || "http://127.0.0.1:5173",
    "Access-Control-Allow-Methods":
      "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });

  response.end(JSON.stringify(data));
}

function safeName(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[^\w\s.-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase()
    .slice(0, 100);
}

function createId(value) {
  return safeName(value) || `item-${Date.now()}`;
}

function encodeStoragePath(filename) {
  return filename
    .split("/")
    .map(encodeURIComponent)
    .join("/");
}

function storageURL(folder, filename) {
  return `${STORAGE_BASE_URL}/${folder}/${encodeStoragePath(filename)}`;
}

async function ensureDirectories() {
  await Promise.all([
    fs.mkdir(PATHS.music, { recursive: true }),
    fs.mkdir(PATHS.artistImages, { recursive: true }),
    fs.mkdir(PATHS.albumImages, { recursive: true }),
    fs.mkdir(PATHS.backups, { recursive: true }),
    fs.mkdir(path.dirname(PATHS.tracks), {
      recursive: true,
    }),
  ]);
}

async function readJSON(file) {
  try {
    const content = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(content);

    if (!Array.isArray(parsed)) {
      throw new Error(
        `${path.basename(file)} harus berisi array JSON.`
      );
    }

    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") {
      await fs.writeFile(file, "[]\n", "utf8");
      return [];
    }

    throw error;
  }
}

async function writeJSON(file, data) {
  const temporaryFile = `${file}.tmp`;

  await fs.writeFile(
    temporaryFile,
    `${JSON.stringify(data, null, 2)}\n`,
    "utf8"
  );

  await fs.rename(temporaryFile, file);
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
    totals: {
      tracks: tracks.length,
      artists: artists.length,
      albums: albums.length,
    },
  };
}

async function backupLibrary() {
  await ensureDirectories();

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const backupDirectory = path.join(
    PATHS.backups,
    timestamp
  );

  await fs.mkdir(backupDirectory, {
    recursive: true,
  });

  for (const key of ["tracks", "artists", "albums"]) {
    await fs.copyFile(
      PATHS[key],
      path.join(backupDirectory, `${key}.json`)
    );
  }

  return backupDirectory;
}

async function saveLibrary(library) {
  const previous = await readLibrary();

  try {
    await backupLibrary();

    await writeJSON(PATHS.tracks, library.tracks);
    await writeJSON(PATHS.artists, library.artists);
    await writeJSON(PATHS.albums, library.albums);
  } catch (error) {
    await Promise.all([
      writeJSON(PATHS.tracks, previous.tracks),
      writeJSON(PATHS.artists, previous.artists),
      writeJSON(PATHS.albums, previous.albums),
    ]).catch(() => {});

    throw error;
  }
}

function getExtension(filename) {
  return path.extname(filename || "").toLowerCase();
}

async function uniqueFilename(directory, originalName) {
  const extension = getExtension(originalName);

  const base =
    safeName(path.basename(originalName, extension)) ||
    "file";

  let candidate = `${base}${extension}`;
  let index = 1;

  while (true) {
    try {
      await fs.access(path.join(directory, candidate));
      candidate = `${base}-${index}${extension}`;
      index++;
    } catch {
      return candidate;
    }
  }
}

async function parseMultipart(request) {
  return new Promise((resolve, reject) => {
    let busboy;

    try {
      busboy = Busboy({
        headers: request.headers,
        limits: {
          fileSize: MAX_FILE_SIZE,
          files: 3,
          fields: 30,
          parts: 35,
        },
      });
    } catch {
      reject(new Error("Format upload tidak valid."));
      return;
    }

    const fields = {};
    const files = {};
    let failed = false;

    busboy.on("field", (name, value) => {
      fields[name] = value;
    });

    busboy.on("file", (name, stream, info) => {
      const chunks = [];

      stream.on("data", (chunk) => {
        chunks.push(chunk);
      });

      stream.on("limit", () => {
        failed = true;
      });

      stream.on("end", () => {
        if (info.filename && !failed) {
          files[name] = {
            filename: path.basename(info.filename),
            mimeType: info.mimeType,
            buffer: Buffer.concat(chunks),
          };
        }
      });
    });

    busboy.on("filesLimit", () => {
      failed = true;
    });

    busboy.on("fieldsLimit", () => {
      failed = true;
    });

    busboy.on("error", reject);

    busboy.on("finish", () => {
      if (failed) {
        reject(
          new Error(
            "Upload terlalu besar atau melewati batas file."
          )
        );
        return;
      }

      resolve({ fields, files });
    });

    request.pipe(busboy);
  });
}

async function saveUploadedFile(file, type) {
  if (!file?.buffer?.length) return null;

  const extension = getExtension(file.filename);

  let directory;
  let folder;

  if (type === "music") {
    if (extension !== ".mp3") {
      throw new Error("File musik harus berformat MP3.");
    }

    directory = PATHS.music;
    folder = "music";
  } else {
    if (!IMAGE_EXTENSIONS.has(extension)) {
      throw new Error(
        "Gambar harus JPG, JPEG, PNG, atau WEBP."
      );
    }

    directory =
      type === "artist"
        ? PATHS.artistImages
        : PATHS.albumImages;

    folder = type === "artist" ? "artists" : "albums";
  }

  await fs.mkdir(directory, {
    recursive: true,
  });

  const filename = await uniqueFilename(
    directory,
    file.filename
  );

  const absolutePath = path.join(directory, filename);

  await fs.writeFile(absolutePath, file.buffer, {
    flag: "wx",
  });

  return {
    filename,
    absolutePath,
    url: storageURL(folder, filename),
  };
}

function findArtist(library, id) {
  return library.artists.find(
    (artist) => artist.id === id
  );
}

function findAlbum(library, id) {
  return library.albums.find(
    (album) => album.id === id
  );
}

function findTrack(library, id) {
  return library.tracks.find(
    (track) => track.id === id
  );
}

function validateText(value, label) {
  const text = String(value || "").trim();

  if (!text) {
    throw new Error(`${label} wajib diisi.`);
  }

  if (text.length > 200) {
    throw new Error(`${label} terlalu panjang.`);
  }

  return text;
}

function getTrackArtistIds(track, artists) {
  if (
    Array.isArray(track.artistIds) &&
    track.artistIds.length
  ) {
    return track.artistIds;
  }

  const artist = artists.find(
    (item) => item.name === track.artist
  );

  return artist ? [artist.id] : [];
}

// ==========================================
// AUTOMATIC ALBUM
// ==========================================

function findOrCreateAlbum(library, artist, coverURL) {
  let album = library.albums.find(
    (item) =>
      item.title.toLowerCase() === artist.name.toLowerCase() &&
      item.artist === artist.name
  );

  if (!album) {
    album = {
      id: createId(`${artist.id}-${artist.name}`),
      title: artist.name,
      artist: artist.name,
      bio: "",
      cover: coverURL,
    };

    if (
      library.albums.some(
        (item) => item.id === album.id
      )
    ) {
      album.id = `${album.id}-${Date.now()}`;
    }

    library.albums.push(album);
  } else if (coverURL && !album.cover) {
    album.cover = coverURL;
  }

  return album;
}

// ==========================================
// UPLOAD TRACK
// ==========================================

async function handleUpload(request, response, origin) {
  const { fields, files } = await parseMultipart(request);
  const library = await readLibrary();

  const title = validateText(
    fields.title,
    "Judul lagu"
  );

  let artist;

  if (fields.newArtist === "true") {
    const artistName = validateText(
      fields.artistName,
      "Nama artis"
    );

    if (
      library.artists.some(
        (item) =>
          item.name.toLowerCase() ===
          artistName.toLowerCase()
      )
    ) {
      throw new Error("Artis tersebut sudah terdaftar.");
    }

    artist = {
      id: createId(artistName),
      name: artistName,
      bio: String(fields.artistBio || "").trim(),
      image: "",
    };

    if (
      library.artists.some(
        (item) => item.id === artist.id
      )
    ) {
      artist.id = `${artist.id}-${Date.now()}`;
    }

    const savedImage = await saveUploadedFile(
      files.artistImage,
      "artist"
    );

    if (savedImage) {
      artist.image = savedImage.url;
    }

    library.artists.push(artist);
  } else {
    artist = findArtist(
      library,
      fields.artistId
    );

    if (!artist) {
      throw new Error("Pilih artis yang valid.");
    }
  }

  // Cover wajib untuk setiap lagu.
  const savedCover = await saveUploadedFile(
    files.albumCover,
    "album"
  );

  if (!savedCover) {
    throw new Error("Cover lagu wajib diupload.");
  }

  // Album otomatis mengikuti nama artis.
  const album = findOrCreateAlbum(
    library,
    artist,
    savedCover.url
  );

  // File musik.
  const savedMusic = await saveUploadedFile(
    files.music,
    "music"
  );

  if (!savedMusic) {
    throw new Error("File MP3 wajib dipilih.");
  }

  const track = {
    id: `storage-${createId(`${artist.id}-${title}`)}`,
    title,
    artist: artist.name,
    artistIds: [artist.id],
    album: album.title,
    cover: savedCover.url,
    src: savedMusic.url,
  };

  if (
    library.tracks.some(
      (item) => item.id === track.id
    )
  ) {
    track.id = `${track.id}-${Date.now()}`;
  }

  library.tracks.push(track);

  await saveLibrary(library);

  sendJSON(
    response,
    201,
    {
      success: true,
      message: "Track berhasil ditambahkan.",
      track,
    },
    origin
  );
}

// ==========================================
// UPDATE TRACK
// ==========================================

async function handleUpdateTrack(
  id,
  request,
  response,
  origin
) {
  const { fields, files } = await parseMultipart(request);
  const library = await readLibrary();

  const track = findTrack(library, id);

  if (!track) {
    throw new Error("Track tidak ditemukan.");
  }

  const title = validateText(
    fields.title,
    "Judul lagu"
  );

  const artist = findArtist(
    library,
    fields.artistId
  );

  if (!artist) {
    throw new Error("Pilih artis yang valid.");
  }

  track.title = title;
  track.artist = artist.name;
  track.artistIds = [artist.id];

  const album = library.albums.find(
    (item) =>
      item.title === track.album &&
      item.artist === artist.name
  );

  track.album = album?.title || artist.name;

  if (files.music?.buffer?.length) {
    const savedMusic = await saveUploadedFile(
      files.music,
      "music"
    );

    track.src = savedMusic.url;
  }

  if (files.cover?.buffer?.length) {
    const savedCover = await saveUploadedFile(
      files.cover,
      "album"
    );

    track.cover = savedCover.url;

    const relatedAlbum = library.albums.find(
      (item) =>
        item.title === track.album &&
        item.artist === artist.name
    );

    if (relatedAlbum) {
      relatedAlbum.cover = savedCover.url;
    }
  }

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Track berhasil diperbarui.",
    },
    origin
  );
}

// ==========================================
// UPDATE ARTIST
// ==========================================

async function handleUpdateArtist(
  id,
  request,
  response,
  origin
) {
  const { fields, files } = await parseMultipart(request);
  const library = await readLibrary();

  const artist = findArtist(library, id);

  if (!artist) {
    throw new Error("Artis tidak ditemukan.");
  }

  const oldName = artist.name;
  const newName = validateText(
    fields.name,
    "Nama artis"
  );

  const duplicate = library.artists.find(
    (item) =>
      item.id !== id &&
      item.name.toLowerCase() ===
        newName.toLowerCase()
  );

  if (duplicate) {
    throw new Error("Nama artis sudah digunakan.");
  }

  artist.name = newName;
  artist.bio = String(fields.bio || "").trim();

  if (files.image?.buffer?.length) {
    const savedImage = await saveUploadedFile(
      files.image,
      "artist"
    );

    artist.image = savedImage.url;
  }

  for (const track of library.tracks) {
    if (
      (track.artistIds || []).includes(id) ||
      track.artist === oldName
    ) {
      track.artist = newName;
      track.artistIds = [id];

      if (track.album === oldName) {
        track.album = newName;
      }
    }
  }

  for (const album of library.albums) {
    if (album.artist === oldName) {
      album.artist = newName;

      if (album.title === oldName) {
        album.title = newName;
      }

      album.id = createId(`${id}-${album.title}`);
    }
  }

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Artis berhasil diperbarui.",
    },
    origin
  );
}

// ==========================================
// UPDATE ALBUM
// ==========================================

async function handleUpdateAlbum(
  id,
  request,
  response,
  origin
) {
  const { fields, files } = await parseMultipart(request);
  const library = await readLibrary();

  const album = findAlbum(library, id);

  if (!album) {
    throw new Error("Album tidak ditemukan.");
  }

  const oldTitle = album.title;
  const oldArtist = album.artist;

  const newTitle = validateText(
    fields.title,
    "Nama album"
  );

  const artist = findArtist(
    library,
    fields.artistId
  );

  if (!artist) {
    throw new Error("Pilih artis yang valid.");
  }

  const duplicate = library.albums.find(
    (item) =>
      item.id !== id &&
      item.title.toLowerCase() ===
        newTitle.toLowerCase() &&
      item.artist === artist.name
  );

  if (duplicate) {
    throw new Error("Album dengan nama tersebut sudah ada.");
  }

  album.title = newTitle;
  album.artist = artist.name;
  album.bio = String(fields.bio || "").trim();

  if (files.cover?.buffer?.length) {
    const savedCover = await saveUploadedFile(
      files.cover,
      "album"
    );

    album.cover = savedCover.url;
  }

  for (const track of library.tracks) {
    if (
      track.album === oldTitle &&
      track.artist === oldArtist
    ) {
      track.album = newTitle;
      track.artist = artist.name;
      track.artistIds = [artist.id];

      if (album.cover) {
        track.cover = album.cover;
      }
    }
  }

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Album berhasil diperbarui.",
    },
    origin
  );
}

// ==========================================
// DELETE
// ==========================================

async function handleDeleteTrack(
  id,
  response,
  origin
) {
  const library = await readLibrary();

  const index = library.tracks.findIndex(
    (track) => track.id === id
  );

  if (index === -1) {
    throw new Error("Track tidak ditemukan.");
  }

  library.tracks.splice(index, 1);

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Track berhasil dihapus.",
    },
    origin
  );
}

async function handleDeleteArtist(
  id,
  response,
  origin
) {
  const library = await readLibrary();
  const artist = findArtist(library, id);

  if (!artist) {
    throw new Error("Artis tidak ditemukan.");
  }

  const usedByTrack = library.tracks.some(
    (track) =>
      (track.artistIds || []).includes(id) ||
      track.artist === artist.name
  );

  const usedByAlbum = library.albums.some(
    (album) => album.artist === artist.name
  );

  if (usedByTrack || usedByAlbum) {
    throw new Error(
      "Artis masih digunakan oleh lagu atau album. Hapus atau ubah relasinya terlebih dahulu."
    );
  }

  library.artists = library.artists.filter(
    (item) => item.id !== id
  );

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Artis berhasil dihapus.",
    },
    origin
  );
}

async function handleDeleteAlbum(
  id,
  response,
  origin
) {
  const library = await readLibrary();
  const album = findAlbum(library, id);

  if (!album) {
    throw new Error("Album tidak ditemukan.");
  }

  const usedByTrack = library.tracks.some(
    (track) =>
      track.album === album.title &&
      (!album.artist || track.artist === album.artist)
  );

  if (usedByTrack) {
    throw new Error(
      "Album masih digunakan oleh lagu. Ubah album lagu terlebih dahulu."
    );
  }

  library.albums = library.albums.filter(
    (item) => item.id !== id
  );

  await saveLibrary(library);

  sendJSON(
    response,
    200,
    {
      success: true,
      message: "Album berhasil dihapus.",
    },
    origin
  );
}

// ==========================================
// ROUTES
// ==========================================

function getRoute(pathname) {
  const match = pathname.match(
    /^\/api\/(tracks|artists|albums)\/([^/]+)$/
  );

  if (!match) return null;

  return {
    type: match[1],
    id: decodeURIComponent(match[2]),
  };
}

async function handleRequest(request, response) {
  const origin = request.headers.origin || "";

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    sendJSON(
      response,
      403,
      {
        success: false,
        error: "Origin tidak diizinkan.",
      },
      origin
    );

    return;
  }

  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      "Access-Control-Allow-Origin":
        origin || "http://127.0.0.1:5173",
      "Access-Control-Allow-Methods":
        "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });

    response.end();
    return;
  }

  const remoteAddress =
    request.socket.remoteAddress || "";

  const isLocal = [
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
  ].includes(remoteAddress);

  if (!isLocal) {
    sendJSON(
      response,
      403,
      {
        success: false,
        error: "API hanya bisa diakses dari komputer lokal.",
      },
      origin
    );

    return;
  }

  const url = new URL(
    request.url,
    `http://${HOST}:${PORT}`
  );

  const pathname = url.pathname;

  try {
    if (
      request.method === "GET" &&
      pathname === "/api/health"
    ) {
      sendJSON(
        response,
        200,
        {
          success: true,
          message: "Music Storage API is running.",
        },
        origin
      );

      return;
    }

    if (
      request.method === "GET" &&
      pathname === "/api/library"
    ) {
      const library = await readLibrary();

      sendJSON(
        response,
        200,
        {
          success: true,
          ...library,
        },
        origin
      );

      return;
    }

    if (
      request.method === "POST" &&
      pathname === "/api/upload"
    ) {
      await handleUpload(request, response, origin);
      return;
    }

    const route = getRoute(pathname);

    if (route) {
      const { type, id } = route;

      if (request.method === "PUT") {
        if (type === "tracks") {
          await handleUpdateTrack(
            id,
            request,
            response,
            origin
          );
        } else if (type === "artists") {
          await handleUpdateArtist(
            id,
            request,
            response,
            origin
          );
        } else {
          await handleUpdateAlbum(
            id,
            request,
            response,
            origin
          );
        }

        return;
      }

      if (request.method === "DELETE") {
        if (type === "tracks") {
          await handleDeleteTrack(
            id,
            response,
            origin
          );
        } else if (type === "artists") {
          await handleDeleteArtist(
            id,
            response,
            origin
          );
        } else {
          await handleDeleteAlbum(
            id,
            response,
            origin
          );
        }

        return;
      }
    }

    sendJSON(
      response,
      404,
      {
        success: false,
        error: "Endpoint tidak ditemukan.",
      },
      origin
    );
  } catch (error) {
    console.error("[API ERROR]", error);

    if (!response.headersSent) {
      sendJSON(
        response,
        400,
        {
          success: false,
          error:
            error.message ||
            "Terjadi kesalahan pada server.",
        },
        origin
      );
    }
  }
}

// ==========================================
// START SERVER
// ==========================================

await ensureDirectories();

const server = http.createServer(handleRequest);

server.listen(PORT, HOST, () => {
  console.log("--------------------------------------");
  console.log(" Music Storage API");
  console.log(` http://${HOST}:${PORT}`);
  console.log("--------------------------------------");
});
