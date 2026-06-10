const API_BASE = window.PROJECT_TILE_URL || 'http://localhost:4000';
const TOKEN_KEY = 'versatiles_token';
const USER_KEY = 'versatiles_user';

const VECTOR_SOURCE_ID = 'project-segments';
const VECTOR_LAYER_ID = 'project-segments-line';
const DRAWING_SOURCE_ID = 'admin-drawing';
const DRAWING_LINE_LAYER_ID = 'admin-drawing-line';
const DRAWING_POINTS_LAYER_ID = 'admin-drawing-points';

const authToken = localStorage.getItem(TOKEN_KEY);
let authUser = null;

try {
	const cachedUser = localStorage.getItem(USER_KEY);
	authUser = cachedUser ? JSON.parse(cachedUser) : null;
} catch (err) {
	authUser = null;
}

function redirectHome() {
	window.location.href = 'index.html';
}

if (!authToken || !authUser || authUser.role !== 'admin') {
	redirectHome();
}

const TILE_URL_TEMPLATE = () => `${API_BASE}/tiles/projects/{z}/{x}/{y}.pbf?v=${Date.now()}`;

const map = new maplibregl.Map({
	container: 'map',
	style: {
		version: 8,
		sources: {
			cyclosm: {
				type: 'raster',
				tiles: [
					'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
					'https://b.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
					'https://c.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png'
				],
				tileSize: 256,
				attribution:
					'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
					'contributors, © <a href="https://www.cyclosm.org/">CyclOSM</a>'
			}
		},
		layers: [
			{
				id: 'cyclosm-basemap',
				type: 'raster',
				source: 'cyclosm'
			}
		]
	},
	center: [-78.639064, 35.780404],
	zoom: 12
});

map.addControl(new maplibregl.NavigationControl(), 'top-right');

const sidebar = document.getElementById('sidebar');
const sidebarToggle = document.getElementById('sidebar-toggle');
const defaultPanel = document.getElementById('admin-default-panel');
const builderPanel = document.getElementById('project-builder-panel');
const builderProjectName = document.getElementById('builder-project-name');
const builderProjectMeta = document.getElementById('builder-project-meta');
const builderStatus = document.getElementById('builder-status');
const segmentList = document.getElementById('segment-list');
const builderDoneBtn = document.getElementById('builder-done-btn');

const newProjectBtn = document.getElementById('new-project-btn');
const exitAdminBtn = document.getElementById('exit-admin-btn');
const adminLogoutBtn = document.getElementById('admin-logout-btn');

const newProjectModal = document.getElementById('new-project-modal');
const newProjectForm = document.getElementById('new-project-form');
const projectLinksList = document.getElementById('project-links-list');
const addProjectLinkBtn = document.getElementById('add-project-link-btn');
const projectFormError = document.getElementById('project-form-error');

const state = {
	currentProject: null,
	segmentCount: 0,
	drawing: {
		active: false,
		coords: [],
		button: null
	}
};

function authorizedFetch(path, options = {}) {
	const headers = options.headers || {};
	return fetch(path, {
		...options,
		headers: {
			...headers,
			Authorization: `Bearer ${authToken}`,
			'Content-Type': 'application/json'
		}
	});
}

function openModal(modal) {
	if (modal) {
		modal.classList.remove('hidden');
	}
}

function closeModal(modal) {
	if (modal) {
		modal.classList.add('hidden');
	}
}

function togglePanels(showBuilder) {
	if (showBuilder) {
		defaultPanel.classList.add('hidden');
		builderPanel.classList.remove('hidden');
	} else {
		defaultPanel.classList.remove('hidden');
		builderPanel.classList.add('hidden');
	}
}

function clearBuilderState() {
	state.currentProject = null;
	state.segmentCount = 0;
	state.drawing = { active: false, coords: [], button: null };
	builderProjectName.textContent = '';
	builderProjectMeta.textContent = '';
	builderStatus.textContent = '';
	segmentList.innerHTML = '';
	resetDrawingLayers();
}

function handleLogout() {
	localStorage.removeItem(TOKEN_KEY);
	localStorage.removeItem(USER_KEY);
	redirectHome();
}

function ensureVectorLayer() {
	if (map.getSource(VECTOR_SOURCE_ID)) return;

	map.addSource(VECTOR_SOURCE_ID, {
		type: 'vector',
		tiles: [TILE_URL_TEMPLATE()],
		minzoom: 8,
		maxzoom: 16
	});

	map.addLayer({
		id: VECTOR_LAYER_ID,
		type: 'line',
		source: VECTOR_SOURCE_ID,
		'source-layer': 'project_segments',
		layout: {
			'line-join': 'round',
			'line-cap': 'round'
		},
		paint: {
			'line-width': 4,
			'line-color': '#1a73e8',
			'line-opacity': 0.9
		}
	});
}

function refreshVectorTiles() {
	const source = map.getSource(VECTOR_SOURCE_ID);
	if (source && typeof source.setTiles === 'function') {
		source.setTiles([TILE_URL_TEMPLATE()]);
	}
}

function ensureDrawingLayers() {
	if (!map.getSource(DRAWING_SOURCE_ID)) {
		map.addSource(DRAWING_SOURCE_ID, {
			type: 'geojson',
			data: { type: 'FeatureCollection', features: [] }
		});
	}

	if (!map.getLayer(DRAWING_LINE_LAYER_ID)) {
		map.addLayer({
			id: DRAWING_LINE_LAYER_ID,
			type: 'line',
			source: DRAWING_SOURCE_ID,
			paint: {
				'line-color': '#ef6c00',
				'line-width': 4
			}
		});
	}

	if (!map.getLayer(DRAWING_POINTS_LAYER_ID)) {
		map.addLayer({
			id: DRAWING_POINTS_LAYER_ID,
			type: 'circle',
			source: DRAWING_SOURCE_ID,
			paint: {
				'circle-radius': 4,
				'circle-color': '#ffffff',
				'circle-stroke-color': '#ef6c00',
				'circle-stroke-width': 2
			}
		});
	}
}

function updateDrawingSource() {
	const source = map.getSource(DRAWING_SOURCE_ID);
	if (!source) return;

	if (!state.drawing.coords.length) {
		source.setData({ type: 'FeatureCollection', features: [] });
		return;
	}

	source.setData({
		type: 'FeatureCollection',
		features: [
			{
				type: 'Feature',
				properties: {},
				geometry: {
					type: 'LineString',
					coordinates: state.drawing.coords
				}
			}
		]
	});
}

function resetDrawingLayers() {
	state.drawing = { active: false, coords: [], button: null };
	updateDrawingSource();
	map.getCanvas().style.cursor = '';
}

function addProjectLinkField(value = '') {
	if (!projectLinksList) return;
	if (projectLinksList.children.length >= 5) return;

	const input = document.createElement('input');
	input.type = 'url';
	input.placeholder = 'https://example.com/resource';
	input.name = 'links';
	input.value = value;
	projectLinksList.appendChild(input);

	if (projectLinksList.children.length >= 5) {
		addProjectLinkBtn.disabled = true;
	}
}

function resetProjectForm() {
	if (newProjectForm) {
		newProjectForm.reset();
	}
	projectFormError.textContent = '';
	projectLinksList.innerHTML = '';
	addProjectLinkBtn.disabled = false;
	addProjectLinkField();
}

function setBuilderStatus(message) {
	if (builderStatus) {
		builderStatus.textContent = message || '';
	}
}

function enterProjectBuilder(project) {
	state.currentProject = project;
	state.segmentCount = 0;
	segmentList.innerHTML = '';
	builderProjectName.textContent = project.name;
	builderProjectMeta.textContent = `${project.project_type.replace(/_/g, ' ')} • ${project.status.replace(/_/g, ' ')}`;
	setBuilderStatus('Click "Add Segment" to begin drawing.');
	togglePanels(true);
	addSegmentButton();
}

function exitProjectBuilder() {
	clearBuilderState();
	togglePanels(false);
}

function addSegmentButton() {
	const entry = document.createElement('div');
	entry.className = 'segment-entry';
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'segment-action';
	button.textContent = '+ Add Segment';
	button.addEventListener('click', () => handleSegmentButton(button));
	entry.appendChild(button);
	segmentList.appendChild(entry);
}

function handleSegmentButton(button) {
	if (!state.currentProject) return;

	if (!state.drawing.active) {
		state.drawing.active = true;
		state.drawing.coords = [];
		state.drawing.button = button;
		button.classList.add('finish');
		button.textContent = 'Finish Segment';
		setBuilderStatus('Click on the map to place segment points.');
		ensureDrawingLayers();
		updateDrawingSource();
		map.getCanvas().style.cursor = 'crosshair';
	} else if (state.drawing.button === button) {
		finishSegmentDrawing();
	}
}

async function finishSegmentDrawing() {
	if (!state.drawing.coords || state.drawing.coords.length < 2) {
		setBuilderStatus('Add at least two points before finishing.');
		return;
	}

	const button = state.drawing.button;
	if (!button) return;

	button.disabled = true;
	button.textContent = 'Saving...';

	try {
		const res = await authorizedFetch(`${API_BASE}/api/projects/${state.currentProject.id}/segments`, {
			method: 'POST',
			body: JSON.stringify({ coordinates: state.drawing.coords })
		});

		const data = await res.json();
		if (!res.ok) {
			throw new Error(data.error || 'Failed to save segment');
		}

		state.segmentCount += 1;
		const wrapper = button.parentElement;
		const label = document.createElement('div');
		label.className = 'segment-label';
		const shortId = data.segment.id.slice(0, 8);
		label.textContent = `Segment ${state.segmentCount}: ${shortId}`;
		wrapper.replaceChild(label, button);

		setBuilderStatus('Segment saved. Add another or click Done.');
		refreshVectorTiles();
		addSegmentButton();
	} catch (err) {
		console.error(err);
		button.disabled = false;
		button.textContent = 'Finish Segment';
		setBuilderStatus(err.message || 'Failed to save segment.');
		return;
	} finally {
		resetDrawingLayers();
		button.classList.remove('finish');
	}
}

async function verifyAdminSession() {
	try {
		const res = await authorizedFetch(`${API_BASE}/auth/me`, { method: 'GET', headers: {} });
		if (!res.ok) {
			handleLogout();
			return;
		}
		const data = await res.json();
		if (!data.user || data.user.role !== 'admin') {
			handleLogout();
		} else {
			authUser = data.user;
		}
	} catch (err) {
		console.error('Session verification failed', err);
		handleLogout();
	}
}

if (sidebar && sidebarToggle) {
	sidebarToggle.addEventListener('click', () => {
		const isOpen = sidebar.classList.toggle('open');
		sidebarToggle.classList.toggle('open', isOpen);
		sidebarToggle.textContent = isOpen ? '<' : '>';
		sidebarToggle.setAttribute('aria-label', isOpen ? 'Close sidebar' : 'Open sidebar');
	});
}

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
	btn.addEventListener('click', () => closeModal(btn.closest('.modal-overlay')));
});

if (newProjectBtn) {
	newProjectBtn.addEventListener('click', () => {
		resetProjectForm();
		openModal(newProjectModal);
	});
}

if (exitAdminBtn) {
	exitAdminBtn.addEventListener('click', () => redirectHome());
}

if (adminLogoutBtn) {
	adminLogoutBtn.addEventListener('click', handleLogout);
}

if (addProjectLinkBtn) {
	addProjectLinkBtn.addEventListener('click', () => addProjectLinkField());
}

if (newProjectForm) {
	newProjectForm.addEventListener('submit', async (event) => {
		event.preventDefault();
		projectFormError.textContent = '';
		const formData = new FormData(newProjectForm);
		const links = Array.from(projectLinksList.querySelectorAll('input'))
			.map((input) => ({
				href: input.value.trim(),
				label: ''
			}))
			.filter((link) => !!link.href)
			.slice(0, 5);

		const payload = {
			name: formData.get('name'),
			projectType: formData.get('projectType'),
			surface: formData.get('surface'),
			status: formData.get('status'),
			constructionYears: formData.get('constructionYears'),
			info: formData.get('info'),
			links
		};

		try {
			const res = await authorizedFetch(`${API_BASE}/api/projects`, {
				method: 'POST',
				body: JSON.stringify(payload)
			});
			const data = await res.json();
			if (!res.ok) {
				throw new Error(data.error || 'Failed to create project');
			}
			closeModal(newProjectModal);
			enterProjectBuilder(data.project);
		} catch (err) {
			projectFormError.textContent = err.message || 'Unable to create project.';
		}
	});
}

if (builderDoneBtn) {
	builderDoneBtn.addEventListener('click', () => exitProjectBuilder());
}

map.on('click', (event) => {
	if (!state.drawing.active) return;
	state.drawing.coords.push([event.lngLat.lng, event.lngLat.lat]);
	updateDrawingSource();
});

map.on('load', () => {
	ensureVectorLayer();
	ensureDrawingLayers();
	verifyAdminSession();
});
