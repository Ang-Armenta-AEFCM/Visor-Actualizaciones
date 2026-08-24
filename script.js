"use strict";

const LEVEL_COLORS = {
  Preescolar: "#0e7490",
  Primaria: "#2563eb",
  Secundaria: "#c2410c",
};

const state = {
  level: "Todos",
  alcaldia: "Todas",
  turno: "Todos",
  condition: "Todas",
  availability: "Todas",
  variation: "Todas",
  indicator: "nivel",
  search: "",
  showSchools: true,
};

const numberFormatter = new Intl.NumberFormat("es-MX");
let schools = [];
let filteredSchools = [];
let map = null;
let markerLayer = null;
let boundaryLayer = null;
let selectedSchool = null;
const alcaldiaBounds = new Map();

document.addEventListener("DOMContentLoaded", initialize);

async function initialize() {
  createIcons();
  bindInterface();
  try {
    const [schoolResponse, boundaryResponse] = await Promise.all([
      fetch("data/escuelas.json"),
      fetch("data/alcaldias.json"),
    ]);
    if (!schoolResponse.ok || !boundaryResponse.ok) throw new Error("No se pudo cargar la información del visor.");
    const schoolPayload = await schoolResponse.json();
    const boundaryPayload = await boundaryResponse.json();
    schools = schoolPayload.escuelas || [];
    createMap(boundaryPayload);
    populateSelects();
    applyFilters();
    setMessage("");
  } catch (error) {
    setMessage(error instanceof Error ? error.message : "No se pudo cargar la información del visor.", true);
  }
}

function createIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
}

function createMap(boundaries) {
  map = L.map("map", { zoomControl: false, minZoom: 9, preferCanvas: true }).setView([19.375, -99.13], 10.8);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  L.control.zoom({ position: "topright" }).addTo(map);

  boundaryLayer = L.geoJSON(boundaries, {
    style: { color: "#1f4e79", weight: 1, fillColor: "#1f4e79", fillOpacity: 0.025, opacity: 0.68 },
    onEachFeature: (feature, layer) => {
      const name = String((feature.properties && feature.properties.NOMGEO) || "");
      if (name && typeof layer.getBounds === "function") alcaldiaBounds.set(normalizePlace(name), layer.getBounds());
      layer.on({
        mouseover: () => layer.setStyle({ weight: 2, fillOpacity: 0.055, opacity: 0.92 }),
        mouseout: () => layer.setStyle({ weight: 1, fillOpacity: 0.025, opacity: 0.68 }),
        click: () => {
          if (typeof layer.getBounds === "function") map.fitBounds(layer.getBounds(), { padding: [28, 28], maxZoom: 13, animate: true });
        },
      });
    },
  }).addTo(map);
  boundaryLayer.bringToBack();
  markerLayer = L.layerGroup().addTo(map);
  map.fitBounds(boundaryLayer.getBounds(), { padding: [10, 10] });
}

function bindInterface() {
  byId("hideFilters").addEventListener("click", hideSidebar);
  byId("showFilters").addEventListener("click", showSidebar);
  byId("mobileMenu").addEventListener("click", () => byId("workspace").classList.contains("sidebar-collapsed") ? showSidebar() : hideSidebar());
  byId("showSchools").addEventListener("change", (event) => { state.showSchools = event.target.checked; drawMarkers(); });
  byId("searchInput").addEventListener("input", (event) => { state.search = event.target.value; renderSearchResults(); applyFilters(); });
  byId("levelFilter").addEventListener("change", changeLevel);
  byId("alcaldiaFilter").addEventListener("change", changeAlcaldia);
  byId("turnoFilter").addEventListener("change", (event) => { state.turno = event.target.value; applyFilters(); });
  byId("conditionFilter").addEventListener("change", (event) => { state.condition = event.target.value; applyFilters(); });
  byId("availabilityFilter").addEventListener("change", (event) => { state.availability = event.target.value; applyFilters(); });
  byId("variationFilter").addEventListener("change", (event) => { state.variation = event.target.value; applyFilters(); });
  byId("indicatorFilter").addEventListener("change", (event) => { state.indicator = event.target.value; drawMarkers(); renderLegend(); });
  byId("fitFiltered").addEventListener("click", fitVisibleSchools);
  byId("resetFilters").addEventListener("click", resetFilters);
  byId("downloadCsv").addEventListener("click", downloadVisibleCsv);
  byId("toggleLegend").addEventListener("click", toggleLegend);
  byId("statsButton").addEventListener("click", openStats);
  byId("closeStats").addEventListener("click", closeStats);
  byId("statsBackdrop").addEventListener("mousedown", (event) => { if (event.target === byId("statsBackdrop")) closeStats(); });
  byId("searchResults").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-school-id]");
    if (!button) return;
    const school = schools.find((row) => row.id === button.dataset.schoolId);
    if (school) focusSchool(school);
    byId("searchResults").classList.add("hidden");
  });
}

function populateSelects() {
  const alcaldias = unique(schools.map((school) => school.alcaldia));
  const turnos = unique(schools.map((school) => school.turno));
  alcaldias.forEach((value) => appendOption("alcaldiaFilter", value));
  turnos.forEach((value) => appendOption("turnoFilter", value));
}

function appendOption(selectId, value) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = value;
  byId(selectId).appendChild(option);
}

function changeLevel(event) {
  state.level = event.target.value;
  if (state.level === "Secundaria") {
    state.condition = "Todas";
    state.variation = "Todas";
    byId("conditionFilter").value = "Todas";
    byId("variationFilter").value = "Todas";
  } else if (state.level === "Preescolar" || state.level === "Primaria") {
    state.availability = "Todas";
    byId("availabilityFilter").value = "Todas";
  }
  updateConditionalFilters();
  applyFilters();
}

function changeAlcaldia(event) {
  state.alcaldia = event.target.value;
  applyFilters();
  if (!map || !boundaryLayer) return;
  if (state.alcaldia === "Todas") {
    map.fitBounds(boundaryLayer.getBounds(), { padding: [10, 10], animate: true });
    return;
  }
  const bounds = alcaldiaBounds.get(normalizePlace(state.alcaldia));
  if (bounds && bounds.isValid()) map.fitBounds(bounds, { padding: [26, 26], maxZoom: 13, animate: true });
}

function updateConditionalFilters() {
  byId("basicOnlyFilters").classList.toggle("hidden", state.level === "Secundaria");
  byId("secondaryFilters").classList.toggle("hidden", state.level === "Preescolar" || state.level === "Primaria");
}

function applyFilters() {
  filteredSchools = schools.filter((school) => {
    if (state.level !== "Todos" && school.nivel !== state.level) return false;
    if (state.alcaldia !== "Todas" && school.alcaldia !== state.alcaldia) return false;
    if (state.turno !== "Todos" && school.turno !== state.turno) return false;
    if (state.condition === "Propuesto" && !school.propuestoOperativo) return false;
    if (state.condition === "Par M/V" && !school.parMV) return false;
    if (state.condition === "Completado" && !school.topCompletado) return false;
    if (state.availability !== "Todas") {
      if (school.nivel !== "Secundaria") return false;
      const value = school.disponibilidadPct || 0;
      if (state.availability === "90-100" && value < 0.9) return false;
      if (state.availability === "75-89" && (value < 0.75 || value >= 0.9)) return false;
      if (state.availability === "menos-75" && value >= 0.75) return false;
    }
    if (state.variation !== "Todas") {
      if (school.nivel === "Secundaria") return false;
      const value = school.variacionPct || 0;
      if (state.variation === "Disminuye" && value >= -0.05) return false;
      if (state.variation === "Estable" && (value < -0.05 || value > 0.05)) return false;
      if (state.variation === "Aumenta" && value <= 0.05) return false;
    }
    if (state.search.trim()) {
      const query = state.search.trim().toLocaleLowerCase("es");
      if (!`${school.cct} ${school.nombre} ${school.colonia || ""}`.toLocaleLowerCase("es").includes(query)) return false;
    }
    return true;
  });
  drawMarkers();
  renderKpis();
  renderLegend();
  byId("visibleCountButton").textContent = String(filteredSchools.length);
  byId("downloadCsv").disabled = filteredSchools.length === 0;
  if (filteredSchools.length === 0 && schools.length) setMessage("No hay planteles con estos filtros.");
  else setMessage("");
  if (!byId("statsBackdrop").classList.contains("hidden")) renderStats();
}

function drawMarkers() {
  if (!markerLayer) return;
  markerLayer.clearLayers();
  if (!state.showSchools) return;
  filteredSchools.forEach((school) => {
    const marker = L.circleMarker([school.latitud, school.longitud], {
      radius: markerRadius(school, state.indicator),
      color: "#ffffff",
      weight: 1.5,
      fillColor: markerColor(school, state.indicator),
      fillOpacity: 0.9,
    });
    const metric = school.nivel === "Secundaria"
      ? `${formatPercent(school.disponibilidadPct)} disponible`
      : `${formatNumber(school.matriculaActual)} actuales · ${formatNumber(school.proyeccionTotal)} proyectados`;
    marker.bindTooltip(`<div class="map-tooltip"><b>${escapeHtml(school.nombre)}</b><span>${escapeHtml(school.cct)} · ${escapeHtml(school.turno)}</span><em>${escapeHtml(metric)}</em></div>`, { direction: "top", offset: [0, -8] });
    marker.on("click", () => focusSchool(school));
    marker.addTo(markerLayer);
  });
}

function markerColor(school, indicator) {
  if (indicator === "nivel") return LEVEL_COLORS[school.nivel];
  if (indicator === "matricula") return "#6d28d9";
  if (indicator === "variacion") {
    if (school.nivel === "Secundaria") return "#94a3b8";
    const value = school.variacionPct || 0;
    if (value <= -0.25) return "#b91c1c";
    if (value < -0.05) return "#ea580c";
    if (value <= 0.05) return "#64748b";
    return "#15803d";
  }
  if (school.nivel !== "Secundaria") return "#94a3b8";
  const value = school.disponibilidadPct || 0;
  if (value >= 0.9) return "#0f766e";
  if (value >= 0.75) return "#ca8a04";
  return "#b91c1c";
}

function markerRadius(school, indicator) {
  if (indicator !== "matricula") return 8;
  const value = school.nivel === "Secundaria" ? school.ocupados || 0 : school.matriculaActual || 0;
  return Math.min(16, 6 + Math.sqrt(value) / 2.4);
}

function focusSchool(school) {
  selectedSchool = school;
  if (map) map.setView([school.latitud, school.longitud], Math.max(map.getZoom(), 15), { animate: true });
  renderDetail(school);
}

function renderDetail(school) {
  const panel = byId("detailPanel");
  panel.innerHTML = detailHtml(school);
  panel.classList.remove("hidden");
  panel.querySelector("[data-close-detail]").addEventListener("click", () => panel.classList.add("hidden"));
  panel.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => {
    panel.querySelectorAll("[data-tab]").forEach((item) => item.classList.toggle("active", item === button));
    panel.querySelectorAll("[data-pane]").forEach((pane) => pane.classList.toggle("hidden", pane.dataset.pane !== button.dataset.tab));
  }));
  createIcons();
}

function detailHtml(school) {
  const secondary = school.nivel === "Secundaria";
  const variationTone = (school.variacion || 0) > 0 ? "positive" : (school.variacion || 0) < 0 ? "negative" : "neutral";
  const location = `${school.domicilio || "Domicilio no disponible"}${school.colonia ? ` · ${school.colonia}` : ""}`;
  const tabs = secondary
    ? `<button class="active" data-tab="summary">Resumen</button><button data-tab="detail">Disponibilidad</button>`
    : `<button class="active" data-tab="summary">Resumen</button><button data-tab="detail">Por grado</button><button data-tab="building">Inmueble</button>`;
  return `
    <div class="detail-heading">
      <div><div class="eyebrow">TOP ${formatNumber(school.ordenTop)} · ${escapeHtml(school.cct)}</div><h2>${escapeHtml(school.nombre)}</h2><div class="tag-row"><span class="tag" style="border-color:${LEVEL_COLORS[school.nivel]};color:${LEVEL_COLORS[school.nivel]}">${escapeHtml(school.nivel)}</span><span class="tag muted">${escapeHtml(school.turno)}</span></div></div>
      <button class="icon-button" data-close-detail type="button" title="Cerrar detalle" aria-label="Cerrar detalle"><i data-lucide="x"></i></button>
    </div>
    <div class="location-line"><i data-lucide="map-pin"></i><span>${escapeHtml(location)}<br><b>${escapeHtml(school.alcaldia)}</b></span></div>
    <div class="detail-tabs ${secondary ? "two" : ""}">${tabs}</div>
    <div class="detail-scroll">
      <div data-pane="summary">${secondary ? secondarySummary(school) : basicSummary(school, variationTone)}</div>
      <div data-pane="detail" class="hidden">${secondary ? secondaryDetail(school) : basicGradeDetail(school)}</div>
      ${secondary ? "" : `<div data-pane="building" class="hidden">${buildingDetail(school)}</div>`}
    </div>`;
}

function basicSummary(school, variationTone) {
  const variationPrefix = (school.variacion || 0) > 0 ? "+" : "";
  const flags = [
    school.propuestoOperativo ? "Propuesto operativo" : "",
    school.parMV ? "Par matutino/vespertino" : "",
    school.topCompletado ? "TOP completado con base" : "",
  ].filter(Boolean);
  return `
    <div class="metric-grid">
      ${metricHtml("Matrícula actual", formatNumber(school.matriculaActual))}
      ${metricHtml("Proyección", formatNumber(school.proyeccionTotal))}
      ${metricHtml("Asignados", formatNumber(school.asignadosTotal))}
      ${metricHtml("Variación", `${variationPrefix}${formatNumber(school.variacion)} · ${formatPercent(school.variacionPct, true)}`, variationTone)}
    </div>
    <section class="detail-section"><h3>Lectura operativa</h3><dl class="data-list">
      ${dataRow("Egresan", formatNumber(school.egresan))}
      ${dataRow("Total de grupos", formatNumber(school.totalGrupos))}
      ${dataRow("Capacidad promedio/aula", formatNumber(school.capacidadPorAula))}
      ${school.nivel === "Primaria" ? dataRow("Demanda para 1°", formatNumber(school.demandaTotal)) : ""}
    </dl></section>
    ${flags.length ? `<section class="detail-section"><h3>Indicadores</h3><div class="flag-list">${flags.map((flag) => `<span>${escapeHtml(flag)}</span>`).join("")}</div>${school.indicadorRevision ? `<p class="note">${escapeHtml(school.indicadorRevision)}</p>` : ""}</section>` : ""}`;
}

function secondarySummary(school) {
  return `
    <div class="availability-hero"><span>Disponibilidad</span><strong>${formatPercent(school.disponibilidadPct)}</strong><div class="availability-track"><span style="width:${(school.disponibilidadPct || 0) * 100}%"></span></div><small>Porción de lugares que permanece disponible</small></div>
    <div class="metric-grid">
      ${metricHtml("Lugares", formatNumber(school.lugares))}
      ${metricHtml("Ocupados", formatNumber(school.ocupados))}
      ${metricHtml("Sobrantes", formatNumber(school.sobrantes), "positive")}
      ${metricHtml("Ocupación", formatPercent(school.ocupacionPct))}
    </div>
    <p class="method-note"><i data-lucide="circle-help"></i>El porcentaje representa espacios disponibles, no matrícula ni sobrecupo.</p>`;
}

function basicGradeDetail(school) {
  const assignments = school.nivel === "Preescolar"
    ? (school.asignadosPorGrado || []).map((value, index) => dataRow(`Asignados a ${index + 1}°`, formatNumber(value))).join("")
    : dataRow("Asignados a 1°", formatNumber(school.asignadosTotal));
  return `
    <section class="detail-section first"><h3>Actual → proyección por grado</h3>${gradeChart(school)}</section>
    <section class="detail-section"><h3>Asignación y capacidad</h3><dl class="data-list">
      ${assignments}
      ${school.nivel === "Primaria" ? dataRow("Aulas disponibles", formatNumber(school.aulasDisponibles)) : ""}
      ${school.nivel === "Primaria" ? dataRow("Aulas propuestas 1°", formatNumber(school.aulasPropuestasPrimero)) : ""}
      ${dataRow("Promedio actual/grado", formatNumber(school.promedioPorGrado))}
    </dl></section>`;
}

function secondaryDetail(school) {
  return `<section class="detail-section first"><h3>Capacidad y uso</h3><dl class="data-list">
    ${dataRow("Aulas disponibles", formatNumber(school.aulasDisponibles))}
    ${dataRow("Capacidad por aula", formatNumber(school.capacidadPorAula))}
    ${dataRow("Ocupados por aula", formatNumber(school.ocupadosPorAula))}
    ${dataRow("Validación aritmética", school.validacion || "Sin observación")}
    ${dataRow("Dirección general", school.direccionGeneral || "Sin dato")}
  </dl></section>`;
}

function buildingDetail(school) {
  const building = school.inmueble || {};
  return `
    <section class="detail-section first"><h3>Uso del inmueble</h3><dl class="data-list">
      ${dataRow("Código", building.codigo || "Sin dato")}
      ${dataRow("Turnos", building.turnos || school.turno)}
      ${dataRow("CCT en inmueble", formatNumber(building.cct))}
      ${dataRow("Matrícula inmueble", formatNumber(building.matricula))}
      ${dataRow("Matutino", formatNumber(building.matutino))}
      ${dataRow("Vespertino", formatNumber(building.vespertino))}
    </dl>${building.otrosCct ? `<p class="note"><b>Otros CCT:</b> ${escapeHtml(building.otrosCct)}</p>` : ""}</section>
    <section class="detail-section"><h3>Contexto administrativo</h3><dl class="data-list">
      ${dataRow("Sostenimiento", school.sostenimiento || "Sin dato")}
      ${dataRow("Dirección general", school.direccionGeneral || "Sin dato")}
      ${dataRow("Tipo CCT", school.tipoCct || "Sin dato")}
    </dl></section>`;
}

function gradeChart(school) {
  const actual = school.actualPorGrado || [];
  const projected = school.proyeccionPorGrado || [];
  const maximum = Math.max(1, ...actual, ...projected);
  const rows = actual.map((value, index) => `<div class="grade-row"><b>${index + 1}°</b><div class="bar-pair"><div class="bar-track"><span class="bar actual" style="width:${value / maximum * 100}%"></span></div><div class="bar-track"><span class="bar projected" style="width:${(projected[index] || 0) / maximum * 100}%"></span></div></div><span class="grade-values">${formatNumber(value)} → ${formatNumber(projected[index])}</span></div>`).join("");
  return `<div class="grade-chart"><div class="grade-legend"><span><i class="actual-dot"></i>Actual</span><span><i class="projected-dot"></i>Proyección</span></div>${rows}</div>`;
}

function metricHtml(label, value, tone = "neutral") {
  return `<div class="metric ${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function dataRow(label, value) {
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
}

function renderKpis() {
  const basic = filteredSchools.filter((school) => school.nivel !== "Secundaria");
  const secondary = filteredSchools.filter((school) => school.nivel === "Secundaria");
  const current = sum(basic, "matriculaActual");
  const assigned = sum(basic, "asignadosTotal");
  const projected = sum(basic, "proyeccionTotal");
  const places = sum(secondary, "lugares");
  const spare = sum(secondary, "sobrantes");
  byId("kpiSchools").textContent = formatNumber(filteredSchools.length);
  byId("kpiSchoolsDetail").textContent = `de ${formatNumber(schools.length)} registros`;
  byId("kpiCurrent").textContent = formatNumber(current);
  byId("kpiAssigned").textContent = formatNumber(assigned);
  byId("kpiProjected").textContent = formatNumber(projected);
  byId("kpiAvailability").textContent = places ? formatPercent(spare / places) : "—";
  byId("kpiAvailabilityDetail").textContent = `${formatNumber(spare)} lugares sobrantes`;
}

function renderLegend() {
  let items;
  if (state.indicator === "nivel") items = [[LEVEL_COLORS.Preescolar, "Preescolar"], [LEVEL_COLORS.Primaria, "Primaria"], [LEVEL_COLORS.Secundaria, "Secundaria"]];
  else if (state.indicator === "variacion") items = [["#b91c1c", "Disminución ≥ 25%"], ["#ea580c", "Disminución 5–24.9%"], ["#64748b", "Estable ±5%"], ["#15803d", "Incremento > 5%"], ["#94a3b8", "No aplica"]];
  else if (state.indicator === "disponibilidad") items = [["#0f766e", "90–100% disponible"], ["#ca8a04", "75–89.9% disponible"], ["#b91c1c", "Menos de 75%"], ["#94a3b8", "No aplica"]];
  else items = [["#6d28d9", "Tamaño = matrícula/ocupados"]];
  byId("legendItems").innerHTML = items.map(([color, label]) => `<span><i style="background:${color}"></i>${escapeHtml(label)}</span>`).join("");
}

function toggleLegend() {
  const legend = byId("mapLegend");
  const collapsed = legend.classList.toggle("collapsed");
  byId("legendItems").classList.toggle("hidden", collapsed);
  byId("toggleLegend").setAttribute("aria-expanded", String(!collapsed));
}

function renderSearchResults() {
  const container = byId("searchResults");
  if (state.search.trim().length < 2) {
    container.classList.add("hidden");
    container.innerHTML = "";
    return;
  }
  const query = state.search.trim().toLocaleLowerCase("es");
  const matches = schools.filter((school) => `${school.cct} ${school.nombre}`.toLocaleLowerCase("es").includes(query)).slice(0, 5);
  container.innerHTML = matches.map((school) => `<button type="button" data-school-id="${escapeAttr(school.id)}"><b>${escapeHtml(school.cct)}</b><span>${escapeHtml(school.nombre)}</span></button>`).join("");
  container.classList.toggle("hidden", matches.length === 0);
}

function fitVisibleSchools() {
  if (!map || !filteredSchools.length) return;
  const bounds = L.latLngBounds(filteredSchools.map((school) => [school.latitud, school.longitud]));
  map.fitBounds(bounds.pad(0.08), { maxZoom: 14, animate: true });
}

function resetFilters() {
  Object.assign(state, { level: "Todos", alcaldia: "Todas", turno: "Todos", condition: "Todas", availability: "Todas", variation: "Todas", search: "" });
  byId("levelFilter").value = "Todos";
  byId("alcaldiaFilter").value = "Todas";
  byId("turnoFilter").value = "Todos";
  byId("conditionFilter").value = "Todas";
  byId("availabilityFilter").value = "Todas";
  byId("variationFilter").value = "Todas";
  byId("searchInput").value = "";
  byId("searchResults").classList.add("hidden");
  updateConditionalFilters();
  applyFilters();
  if (map && boundaryLayer) map.fitBounds(boundaryLayer.getBounds(), { padding: [10, 10], animate: true });
}

function hideSidebar() {
  byId("workspace").classList.add("sidebar-collapsed");
  byId("filterPanel").classList.add("closed");
  byId("showFilters").classList.remove("hidden");
  window.setTimeout(() => map && map.invalidateSize(), 220);
}

function showSidebar() {
  byId("workspace").classList.remove("sidebar-collapsed");
  byId("filterPanel").classList.remove("closed");
  byId("showFilters").classList.add("hidden");
  window.setTimeout(() => map && map.invalidateSize(), 220);
}

function openStats() {
  renderStats();
  byId("statsBackdrop").classList.remove("hidden");
}

function closeStats() {
  byId("statsBackdrop").classList.add("hidden");
}

function renderStats() {
  const count = (level) => filteredSchools.filter((school) => school.nivel === level).length;
  const current = sum(filteredSchools, "matriculaActual");
  const projected = sum(filteredSchools, "proyeccionTotal");
  const places = sum(filteredSchools, "lugares");
  const spare = sum(filteredSchools, "sobrantes");
  const cards = [
    ["Preescolar", count("Preescolar")],
    ["Primaria", count("Primaria")],
    ["Secundaria", count("Secundaria")],
    ["Matrícula actual*", formatNumber(current)],
    ["Proyección*", formatNumber(projected)],
    ["Disponibilidad sec.", formatPercent(places ? spare / places : 0)],
  ];
  byId("statsLevels").innerHTML = cards.map(([label, value]) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");

  const groups = new Map();
  filteredSchools.forEach((school) => {
    const row = groups.get(school.alcaldia) || { schools: 0, current: 0, projected: 0, places: 0, spare: 0 };
    row.schools += 1;
    row.current += school.matriculaActual || 0;
    row.projected += school.proyeccionTotal || 0;
    row.places += school.lugares || 0;
    row.spare += school.sobrantes || 0;
    groups.set(school.alcaldia, row);
  });
  byId("statsTable").innerHTML = [...groups.entries()].sort((a, b) => b[1].schools - a[1].schools).map(([name, row]) => `<tr><td>${escapeHtml(name)}</td><td>${formatNumber(row.schools)}</td><td>${formatNumber(row.current)}</td><td>${formatNumber(row.projected)}</td><td>${row.places ? formatPercent(row.spare / row.places) : "—"}</td></tr>`).join("");
}

function downloadVisibleCsv() {
  if (!filteredSchools.length) return;
  const header = ["Nivel", "Orden TOP", "CCT", "Nombre", "Turno", "Alcaldía", "Latitud", "Longitud", "Matrícula actual", "Asignados", "Proyección", "Variación", "Variación %", "Lugares secundaria", "Ocupados", "Sobrantes", "Disponibilidad %", "Propuesto operativo", "Par M/V"];
  const rows = filteredSchools.map((school) => [school.nivel, school.ordenTop, school.cct, school.nombre, school.turno, school.alcaldia, school.latitud, school.longitud, school.matriculaActual, school.asignadosTotal, school.proyeccionTotal, school.variacion, school.variacionPct, school.lugares, school.ocupados, school.sobrantes, school.disponibilidadPct, school.propuestoOperativo ? "Sí" : "No", school.parMV ? "Sí" : "No"]);
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "planteles_filtrados.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

function setMessage(message, error = false) {
  const element = byId("mapMessage");
  element.textContent = message;
  element.classList.toggle("error", error);
  element.classList.toggle("hidden", !message);
}

function formatNumber(value) {
  return numberFormatter.format(Number(value) || 0);
}

function formatPercent(value, signed = false) {
  const normalized = Number(value) || 0;
  const prefix = signed && normalized > 0 ? "+" : "";
  return `${prefix}${(normalized * 100).toFixed(1)}%`;
}

function sum(rows, field) {
  return rows.reduce((total, row) => total + (Number(row[field]) || 0), 0);
}

function unique(values) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
}

function normalizePlace(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").trim();
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]);
}

function escapeAttr(value) {
  return escapeHtml(value);
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function byId(id) {
  return document.getElementById(id);
}
