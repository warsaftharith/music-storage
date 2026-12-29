
const API_URL = "http://127.0.0.1:3030/api";

let library = {
  tracks: [],
  artists: [],
  albums: [],
  totals: { tracks: 0, artists: 0, albums: 0 },
};

const $ = (selector) => document.querySelector(selector);

const elements = {
  serverStatus: $("#server-status"),
  statusDot: $(".status-dot"),
  totalTracks: $("#total-tracks"),
  totalArtists: $("#total-artists"),
  totalAlbums: $("#total-albums"),
  recentTracks: $("#recent-tracks"),
  allTracks: $("#all-tracks"),
  artistGrid: $("#artist-grid"),
  albumGrid: $("#album-grid"),
  modal: $("#upload-modal"),
  form: $("#upload-form"),
  artistSelect: $("#artist-select"),
  albumSelect: $("#album-select"),
  newArtist: $("#new-artist"),
  newAlbum: $("#new-album"),
  newArtistFields: $("#new-artist-fields"),
  newAlbumFields: $("#new-album-fields"),
  formError: $("#form-error"),
  submitButton: $("#submit-upload"),
  toast: $("#toast"),
};

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character]);
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");

  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    elements.toast.classList.remove("show");
  }, 2800);
}

function showError(message) {
  elements.formError.textContent = message;
  elements.formError.classList.remove("hidden");
}

function hideError() {
  elements.formError.textContent = "";
  elements.formError.classList.add("hidden");
}

function renderStats() {
  elements.totalTracks.textContent = library.tracks.length;
  elements.totalArtists.textContent = library.artists.length;
  elements.totalAlbums.textContent = library.albums.length;
}

function getTrackCover(track) {
  if (track.cover) return track.cover;

  const album = library.albums.find(
    (item) => item.title === track.album && item.artist === track.artist
  );

  if (album?.cover) return album.cover;

  const artist = library.artists.find(
    (item) => item.name === track.artist
  );

  return artist?.image || "";
}

function trackMarkup(track) {
  const cover = getTrackCover(track);

  return `
    <article class="track-row">
      <img
        class="track-cover"
        src="${escapeHTML(cover)}"
        alt=""
        onerror="this.style.visibility='hidden'"
      />
      <div class="track-info">
        <strong>${escapeHTML(track.title)}</strong>
        <span>${escapeHTML(track.artist)}</span>
      </div>
      <div class="track-album">${escapeHTML(track.album || "Single")}</div>
    </article>
  `;
}

function renderTracks() {
  const tracks = [...library.tracks].reverse();

  if (!tracks.length) {
    elements.recentTracks.innerHTML =
      '<div class="empty-state">Belum ada lagu tersimpan.</div>';
    elements.allTracks.innerHTML =
      '<div class="empty-state">Belum ada lagu tersimpan.</div>';
    return;
  }

  elements.recentTracks.innerHTML = tracks
    .slice(0, 5)
    .map(trackMarkup)
    .join("");

  renderTrackSearch();
}

function renderTrackSearch() {
  const keyword = ($("#track-search")?.value || "").trim().toLowerCase();

  const filtered = [...library.tracks]
    .reverse()
    .filter((track) => {
      return (
        String(track.title || "").toLowerCase().includes(keyword) ||
        String(track.artist || "").toLowerCase().includes(keyword) ||
        String(track.album || "").toLowerCase().includes(keyword)
      );
    });

  elements.allTracks.innerHTML = filtered.length
    ? filtered.map(trackMarkup).join("")
    : '<div class="empty-state">Lagu tidak ditemukan.</div>';
}

function renderArtists() {
  if (!library.artists.length) {
    elements.artistGrid.innerHTML =
      '<div class="empty-state">Belum ada artis.</div>';
    return;
  }

  elements.artistGrid.innerHTML = library.artists.map((artist) => {
    const trackCount = library.tracks.filter((track) =>
      Array.isArray(track.artistIds)
        ? track.artistIds.includes(artist.id)
        : track.artist === artist.name
    ).length;

    return `
      <article class="media-card">
        <img
          src="${escapeHTML(artist.image || "")}"
          alt=""
          onerror="this.style.visibility='hidden'"
        />
        <strong>${escapeHTML(artist.name)}</strong>
        <span>${trackCount} tracks</span>
      </article>
    `;
  }).join("");
}

function renderAlbums() {
  if (!library.albums.length) {
    elements.albumGrid.innerHTML =
      '<div class="empty-state">Belum ada album.</div>';
    return;
  }

  elements.albumGrid.innerHTML = library.albums.map((album) => {
    const count = library.tracks.filter(
      (track) =>
        track.album === album.title &&
        track.artist === album.artist
    ).length;

    return `
      <article class="media-card">
        <img
          src="${escapeHTML(album.cover || "")}"
          alt=""
          onerror="this.style.visibility='hidden'"
        />
        <strong>${escapeHTML(album.title)}</strong>
        <span>${escapeHTML(album.artist)} · ${count} tracks</span>
      </article>
    `;
  }).join("");
}

function renderArtistOptions() {
  elements.artistSelect.innerHTML = `
    <option value="">Pilih artis</option>
    ${library.artists.map((artist) => `
      <option value="${escapeHTML(artist.id)}">
        ${escapeHTML(artist.name)}
      </option>
    `).join("")}
  `;
}

function renderAlbumOptions() {
  const artistId = elements.artistSelect.value;
  const artist = library.artists.find((item) => item.id === artistId);

  const albums = artist
    ? library.albums.filter((album) => album.artist === artist.name)
    : [];

  elements.albumSelect.innerHTML = `
    <option value="">Pilih album</option>
    ${albums.map((album) => `
      <option value="${escapeHTML(album.id)}">
        ${escapeHTML(album.title)}
      </option>
    `).join("")}
  `;
}

async function loadLibrary() {
  elements.serverStatus.textContent = "Connecting...";
  elements.statusDot.classList.remove("online");

  try {
    const response = await fetch(`${API_URL}/library`);

    if (!response.ok) {
      throw new Error(`Server merespons HTTP ${response.status}`);
    }

    const result = await response.json();

    if (!result.success) {
      throw new Error(result.error || "Gagal membaca library.");
    }

    library = {
      tracks: Array.isArray(result.tracks) ? result.tracks : [],
      artists: Array.isArray(result.artists) ? result.artists : [],
      albums: Array.isArray(result.albums) ? result.albums : [],
      totals: result.totals || {},
    };

    elements.serverStatus.textContent = "Connected";
    elements.statusDot.classList.add("online");

    renderStats();
    renderTracks();
    renderArtists();
    renderAlbums();
    renderArtistOptions();
    renderAlbumOptions();
  } catch (error) {
    elements.serverStatus.textContent = "Connection failed";
    elements.statusDot.classList.remove("online");

    elements.recentTracks.innerHTML =
      `<div class="empty-state">${escapeHTML(error.message)}. Pastikan server API berjalan.</div>`;

    elements.allTracks.innerHTML =
      '<div class="empty-state">Tidak dapat memuat data library.</div>';

    showToast("Gagal terhubung ke server API.");
  }
}

function openModal() {
  elements.modal.classList.add("open");
  hideError();
}

function closeModal() {
  elements.modal.classList.remove("open");
}

function updateConditionalFields() {
  elements.newArtistFields.classList.toggle(
    "hidden",
    !elements.newArtist.checked
  );

  elements.newAlbumFields.classList.toggle(
    "hidden",
    !elements.newAlbum.checked
  );

  elements.artistSelect.disabled = elements.newArtist.checked;
  elements.albumSelect.disabled = elements.newAlbum.checked;
}

function validateUpload() {
  const title = $("#track-title").value.trim();
  const music = $("#music-file").files[0];

  if (!title) return "Judul lagu wajib diisi.";
  if (!music) return "Pilih file musik terlebih dahulu.";

  if (music.size > 100 * 1024 * 1024) {
    return "Ukuran file musik maksimal 100 MB.";
  }

  if (elements.newArtist.checked) {
    if (!$("#artist-name").value.trim()) {
      return "Nama artis baru wajib diisi.";
    }

    if (!$("#artist-image").files[0]) {
      return "Foto artis baru wajib dipilih.";
    }
  } else if (!elements.artistSelect.value) {
    return "Pilih artis terlebih dahulu.";
  }

  if (elements.newAlbum.checked) {
    if (!$("#album-title").value.trim()) {
      return "Nama album baru wajib diisi.";
    }

    if (!$("#album-cover").files[0]) {
      return "Cover album baru wajib dipilih.";
    }
  } else if (!elements.albumSelect.value) {
    return "Pilih album terlebih dahulu.";
  }

  return null;
}

async function uploadTrack(event) {
  event.preventDefault();
  hideError();

  const validationError = validateUpload();

  if (validationError) {
    showError(validationError);
    return;
  }

  const formData = new FormData();

  const title = $("#track-title").value.trim();
  const music = $("#music-file").files[0];
  const newArtist = elements.newArtist.checked;
  const newAlbum = elements.newAlbum.checked;

  formData.append("title", title);
  formData.append("music", music);

  formData.append("newArtist", newArtist ? "true" : "false");
  formData.append("newAlbum", newAlbum ? "true" : "false");

  if (newArtist) {
    formData.append("artistName", $("#artist-name").value.trim());
    formData.append("artistBio", $("#artist-bio").value.trim());
    formData.append("artistImage", $("#artist-image").files[0]);
  } else {
    formData.append("artistId", elements.artistSelect.value);
  }

  if (newAlbum) {
    formData.append("album", $("#album-title").value.trim());
    formData.append("albumTitle", $("#album-title").value.trim());
    formData.append("cover", $("#album-cover").files[0]);
  } else {
    const selectedAlbum = library.albums.find(
      (album) => album.id === elements.albumSelect.value
    );

    if (!selectedAlbum) {
      showError("Album yang dipilih tidak ditemukan.");
      return;
    }

    formData.append("album", selectedAlbum.title);
    formData.append("albumId", selectedAlbum.id);
  }

  elements.submitButton.disabled = true;
  elements.submitButton.textContent = "Uploading...";

  try {
    const response = await fetch(`${API_URL}/upload`, {
      method: "POST",
      body: formData,
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.error || "Upload gagal.");
    }

    elements.form.reset();
    updateConditionalFields();

    closeModal();
    await loadLibrary();

    showToast("Lagu berhasil ditambahkan ke music storage!");
  } catch (error) {
    showError(error.message);
  } finally {
    elements.submitButton.disabled = false;
    elements.submitButton.textContent = "Upload track";
  }
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((view) => {
    view.classList.remove("active");
  });

  document.querySelectorAll(".nav-item").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.view === viewName
    );
  });

  const target = $(`#view-${viewName}`);

  if (target) target.classList.add("active");

  const title = {
    overview: "Overview",
    tracks: "Tracks",
    artists: "Artists",
    albums: "Albums",
  }[viewName] || "Overview";

  $("#page-title").textContent = title;
  $("#breadcrumb-current").textContent = title;
}

document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    switchView(button.dataset.view);
  });
});

document.querySelectorAll("[data-go]").forEach((button) => {
  button.addEventListener("click", () => {
    switchView(button.dataset.go);
  });
});

$("#refresh-button").addEventListener("click", loadLibrary);
$("#open-upload").addEventListener("click", openModal);
$("#close-upload").addEventListener("click", closeModal);

elements.modal.addEventListener("click", (event) => {
  if (event.target === elements.modal) closeModal();
});

elements.newArtist.addEventListener("change", updateConditionalFields);
elements.newAlbum.addEventListener("change", updateConditionalFields);

elements.artistSelect.addEventListener("change", () => {
  renderAlbumOptions();
});

$("#track-search").addEventListener("input", renderTrackSearch);

elements.form.addEventListener("submit", uploadTrack);

updateConditionalFields();
loadLibrary();
