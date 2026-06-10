const API_BASE = window.PROJECT_TILE_URL || 'http://localhost:4000';
const SEGMENT_SOURCE_ID = 'project-segments';
const SEGMENT_LAYER_ID = 'project-segments-line';
const TOKEN_KEY = 'versatiles_token';
const USER_KEY = 'versatiles_user';

const PROJECT_TYPE_FILTERS = [
	{ key: 'greenways', value: 'greenway' },
	{ key: 'multiUsePaths', value: 'multi_use_path' }
];

const STATUS_FILTERS = [
	{ key: 'planning', value: 'planning' },
	{ key: 'underConstruction', value: 'under_construction' }
];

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
const sidebarActions = document.getElementById('sidebar-actions');
const filterInputs = document.querySelectorAll('[data-filter-group]');

const authModal = document.getElementById('auth-modal');
const authTabs = document.querySelectorAll('[data-auth-tab]');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const authError = document.getElementById('auth-error');

const submissionModal = document.getElementById('submission-modal');
const submissionListModal = document.getElementById('submission-list-modal');
const editProjectModal = document.getElementById('edit-project-modal');
const submissionForm = document.getElementById('submission-form');
const submissionLinksContainer = document.getElementById('submission-links');
const addLinkFieldBtn = document.getElementById('add-link-field');
const submissionFeedback = document.getElementById('submission-feedback');
const submissionList = document.getElementById('submission-list');

const appState = {
	auth: {
		token: localStorage.getItem(TOKEN_KEY) || null,
		user: (() => {
			const cached = localStorage.getItem(USER_KEY);
			try {
				return cached ? JSON.parse(cached) : null;
			} catch (err) {
				return null;
			}
		})()
	},
	role: 'guest',
	filters: {
		projectTypes: {
			greenways: true,
			multiUsePaths: true
		},
		statuses: {
			underConstruction: true,
			planning: true
		}
	},
	submissions: []
};

appState.role = appState.auth.user?.role || 'guest';

function initializeSegmentLayer() {
	if (map.getSource(SEGMENT_SOURCE_ID)) return;

	map.addSource(SEGMENT_SOURCE_ID, {
		type: 'vector',
		tiles: [TILE_URL_TEMPLATE()],
		minzoom: 8,
		maxzoom: 16
	});

	map.addLayer({
		id: SEGMENT_LAYER_ID,
		type: 'line',
		source: SEGMENT_SOURCE_ID,
		'source-layer': 'project_segments',
		layout: {
			'line-join': 'round',
			'line-cap': 'round'
		},
		paint: {
			'line-width': 4,
			'line-color': [
				'match',
				['get', 'status'],
				'under_construction', '#ff7f0e',
				'planning', '#1a73e8',
				'completed', '#2ca02c',
				'#1a73e8'
			],
			'line-opacity': 0.9
		}
	});

	applyProjectFilters();
}

function getSelectedFilterValues(filterGroup, filterMap) {
	return filterMap
		.filter((item) => filterGroup[item.key])
		.map((item) => item.value);
}

function applyProjectFilters() {
	if (!map.getLayer(SEGMENT_LAYER_ID)) return;
	const source = map.getSource(SEGMENT_SOURCE_ID);
	if (source && typeof source.setTiles === 'function') {
		source.setTiles([TILE_URL_TEMPLATE()]);
	}

	const selectedTypes = getSelectedFilterValues(appState.filters.projectTypes, PROJECT_TYPE_FILTERS);
	const selectedStatuses = getSelectedFilterValues(appState.filters.statuses, STATUS_FILTERS);

	const filterExpression = ['all'];
	const totalTypeOptions = PROJECT_TYPE_FILTERS.length;
	const totalStatusOptions = STATUS_FILTERS.length;

	if (!selectedTypes.length || !selectedStatuses.length) {
		filterExpression.push(['literal', false]);
	} else {
		if (selectedTypes.length < totalTypeOptions) {
			filterExpression.push(['in', ['get', 'project_type'], ...selectedTypes]);
		}
		if (selectedStatuses.length < totalStatusOptions) {
			filterExpression.push(['in', ['get', 'status'], ...selectedStatuses]);
		}
	}

	map.setFilter(SEGMENT_LAYER_ID, filterExpression);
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

function openAuthModal(tab = 'login') {
	switchAuthTab(tab);
	authError.textContent = '';
	openModal(authModal);
}

function switchAuthTab(tab) {
	authTabs.forEach((button) => {
		const active = button.dataset.authTab === tab;
		button.classList.toggle('active', active);
	});
	if (tab === 'signup') {
		loginForm.classList.add('hidden');
		signupForm.classList.remove('hidden');
	} else {
		signupForm.classList.add('hidden');
		loginForm.classList.remove('hidden');
	}
}

function setAuth(token, user, persist = true) {
	appState.auth.token = token;
	appState.auth.user = user;
	appState.role = user?.role || 'guest';

	if (persist) {
		if (token) {
			localStorage.setItem(TOKEN_KEY, token);
		} else {
			localStorage.removeItem(TOKEN_KEY);
		}

		if (user) {
			localStorage.setItem(USER_KEY, JSON.stringify(user));
		} else {
			localStorage.removeItem(USER_KEY);
		}
	}

	renderSidebarActions();
}

function clearAuth() {
	setAuth(null, null);
}

async function verifySession() {
	if (!appState.auth.token) return;

	try {
		const res = await fetch(`${API_BASE}/auth/me`, {
			headers: {
				Authorization: `Bearer ${appState.auth.token}`
			}
		});

		if (!res.ok) {
			clearAuth();
			return;
		}

		const data = await res.json();
		if (data.user) {
			setAuth(appState.auth.token, data.user);
		}
	} catch (err) {
		console.error('Session validation failed', err);
		clearAuth();
	}
}

function handleLogout() {
	clearAuth();
}

function renderSidebarActions() {
	if (!sidebarActions) return;
	sidebarActions.innerHTML = '';
	let actions = [];
	if (appState.role === 'guest') {
		actions = [
			{ label: 'Login / Sign Up', handler: () => openAuthModal('login') }
		];
	} else if (appState.role === 'basic') {
		actions = [
			{ label: 'Submit Change/Project', handler: openSubmissionModal },
			{ label: 'Logout', handler: handleLogout }
		];
	} else if (appState.role === 'admin') {
		actions = [
			{ label: 'Changes/Project Submissions', handler: openSubmissionListModal },
			{ label: 'Enter Admin Mode', handler: () => window.location.assign('admin.html') },
			{ label: 'Logout', handler: handleLogout }
		];
	}

	actions.forEach((action) => {
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'sidebar-link';
		btn.textContent = action.label;
		btn.addEventListener('click', action.handler);
		sidebarActions.appendChild(btn);
	});
}

function openSubmissionModal() {
	resetSubmissionForm();
	openModal(submissionModal);
}

function openSubmissionListModal() {
	renderSubmissionList();
	openModal(submissionListModal);
}

function resetSubmissionForm() {
	if (submissionForm) {
		submissionForm.reset();
	}
	if (submissionFeedback) {
		submissionFeedback.textContent = '';
	}
	if (submissionLinksContainer) {
		submissionLinksContainer.innerHTML = '';
		addLinkField();
	}
}

function addLinkField(value = '') {
	if (!submissionLinksContainer) return;
	if (submissionLinksContainer.children.length >= 5) return;
	const input = document.createElement('input');
	input.type = 'url';
	input.placeholder = 'https://example.com/resource';
	input.name = 'links';
	input.value = value;
	submissionLinksContainer.appendChild(input);
	updateAddLinkButtonState();
}

function updateAddLinkButtonState() {
	if (!addLinkFieldBtn) return;
	const linkCount = submissionLinksContainer ? submissionLinksContainer.children.length : 0;
	addLinkFieldBtn.disabled = linkCount >= 5;
}

function renderSubmissionList() {
	if (!submissionList) return;
	submissionList.innerHTML = '';
	if (!appState.submissions.length) {
		const empty = document.createElement('p');
		empty.textContent = 'No submissions yet.';
		submissionList.appendChild(empty);
		return;
	}

	appState.submissions.forEach((submission) => {
		const item = document.createElement('div');
		item.className = 'submission-item';
		const title = document.createElement('h4');
		title.textContent = submission.projectName;
		const desc = document.createElement('p');
		desc.textContent = submission.description;
		const small = document.createElement('small');
		small.textContent = `Links: ${submission.links.length}`;

		item.appendChild(title);
		item.appendChild(desc);
		if (submission.links.length) {
			const list = document.createElement('ul');
			submission.links.forEach((link) => {
				const li = document.createElement('li');
				const anchor = document.createElement('a');
				anchor.href = link;
				anchor.target = '_blank';
				anchor.rel = 'noopener noreferrer';
				anchor.textContent = link;
				li.appendChild(anchor);
				list.appendChild(li);
			});
			item.appendChild(list);
		}
		item.appendChild(small);
		submissionList.appendChild(item);
	});
}

async function handleAuthFormSubmit(event) {
	event.preventDefault();
	const form = event.target;
	const mode = form.dataset.mode;
	const formData = new FormData(form);
	const payload = {
		email: (formData.get('email') || '').toString().trim(),
		password: (formData.get('password') || '').toString()
	};

	authError.textContent = '';

	try {
		const res = await fetch(`${API_BASE}/auth/${mode}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(payload)
		});

		const data = await res.json();

		if (!res.ok) {
			authError.textContent = data.error || 'Something went wrong';
			return;
		}

		if (data.token && data.user) {
			setAuth(data.token, data.user);
			closeModal(authModal);
		}
	} catch (err) {
		console.error('Auth submit failed', err);
		authError.textContent = 'Unable to reach the server.';
	}
}

// Sidebar toggle
if (sidebar && sidebarToggle) {
	sidebarToggle.addEventListener('click', () => {
		const isOpen = sidebar.classList.toggle('open');
		sidebarToggle.classList.toggle('open', isOpen);
		sidebarToggle.textContent = isOpen ? '<' : '>';
		sidebarToggle.setAttribute('aria-label', isOpen ? 'Close sidebar' : 'Open sidebar');
	});
}

// Filter checkboxes
filterInputs.forEach((input) => {
	input.addEventListener('change', (event) => {
		const group = event.target.dataset.filterGroup;
		const key = event.target.dataset.filterKey;
		const checked = event.target.checked;
		if (appState.filters[group]) {
			appState.filters[group][key] = checked;
			applyProjectFilters();
		}
	});
});

// Modal closing
document.querySelectorAll('[data-close-modal]').forEach((btn) => {
	btn.addEventListener('click', () => {
		const modal = btn.closest('.modal-overlay');
		closeModal(modal);
	});
});

authTabs.forEach((button) => {
	button.addEventListener('click', () => switchAuthTab(button.dataset.authTab));
});

if (loginForm) {
	loginForm.addEventListener('submit', handleAuthFormSubmit);
}

if (signupForm) {
	signupForm.addEventListener('submit', handleAuthFormSubmit);
}

if (addLinkFieldBtn) {
	addLinkFieldBtn.addEventListener('click', () => addLinkField());
}

if (submissionForm) {
	submissionForm.addEventListener('submit', (event) => {
		event.preventDefault();
		const formData = new FormData(submissionForm);
		const projectName = (formData.get('projectName') || '').toString().trim();
		const description = (formData.get('description') || '').toString().trim();
		const links = submissionLinksContainer ? Array.from(submissionLinksContainer.querySelectorAll('input'))
			.map((input) => input.value.trim())
			.filter(Boolean)
			.slice(0, 5) : [];

		appState.submissions.push({
			id: Date.now(),
			projectName,
			description,
			links
		});

		if (submissionFeedback) {
			submissionFeedback.textContent = 'Submission received! An admin will review it soon.';
		}
		submissionForm.reset();
		if (submissionLinksContainer) {
			submissionLinksContainer.innerHTML = '';
		}
		addLinkField();
		updateAddLinkButtonState();
	});
}

renderSidebarActions();
resetSubmissionForm();
verifySession();

map.on('load', () => {
	initializeSegmentLayer();
});
