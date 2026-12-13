/**
 * The logbook's transport maps, one under another. Each city's map
 * (public/travel/logbook/metro-<city>.svg) loads when it's scrolled near.
 * Each starts zoomed in a little on the middle of its city. There, swipes
 * and the wheel scroll the page as usual; zoomed in further (a pinch, a
 * double tap, the buttons, or Ctrl/⌘ and the wheel), dragging moves the map.
 * The mouse drags the map at any zoom. Pointing at (or tapping) a station shows its name;
 * a stretch of line I've ridden, every station along it.
 */

interface View {
	x: number;
	y: number;
	width: number;
	height: number;
}

const MAX_ZOOM = 8;
/** Pointer travel, in pixels, beyond which a press is a drag rather than a tap */
const TAP_SLOP = 6;

export function startMetroMaps(root: HTMLElement | null) {
	if (!root) return;
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				observer.unobserve(entry.target);
				const panel = entry.target as HTMLElement;
				void loadMap(panel, panel.querySelector<HTMLElement>("[data-metro-tooltip]")!);
			}
		},
		{ rootMargin: "300px 0px" },
	);
	for (const panel of root.querySelectorAll<HTMLElement>("[data-metro-map]")) observer.observe(panel);
}

async function loadMap(panel: HTMLElement, tooltip: HTMLElement) {
	if (panel.dataset.loaded) return;
	panel.dataset.loaded = "loading";
	const viewport = panel.querySelector<HTMLElement>(".metro-viewport")!;
	const response = await fetch(panel.dataset.metroMap!);
	if (!response.ok) {
		delete panel.dataset.loaded;
		return;
	}
	// Our own file, from our own origin
	viewport.innerHTML = await response.text();
	const svg = viewport.querySelector("svg")!;
	svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
	panel.dataset.loaded = "true";
	makeExplorable(panel, viewport, svg, tooltip);
}

function makeExplorable(panel: HTMLElement, viewport: HTMLElement, svg: SVGSVGElement, tooltip: HTMLElement) {
	const whole = svg.viewBox.baseVal;
	const full: View = { x: whole.x, y: whole.y, width: whole.width, height: whole.height };
	// Where the map starts: zoomed in a little on the middle of the city
	const [startX, startY, startWidth, startHeight] = (svg.dataset.start ?? "").split(" ").map(Number);
	const start: View = startWidth ? { x: startX, y: startY, width: startWidth, height: startHeight } : { ...full };
	let view = { ...start };

	const apply = () => {
		svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.width} ${view.height}`);
		panel.querySelector<HTMLButtonElement>("[data-zoom=out]")!.disabled = view.width >= full.width - 1e-6;
		panel.querySelector<HTMLButtonElement>("[data-zoom=in]")!.disabled = view.width <= full.width / MAX_ZOOM + 1e-6;
		// Zoomed in further than it starts, a drag moves the map; otherwise it scrolls the page
		viewport.classList.toggle("is-zoomed", view.width < start.width - 1e-6);
	};

	/** The map's units per screen pixel, as the SVG fits its box */
	const unitsPerPixel = () => {
		const box = viewport.getBoundingClientRect();
		return Math.max(view.width / box.width, view.height / box.height);
	};

	/** The map point under a screen point */
	const mapPoint = (clientX: number, clientY: number) => {
		const box = viewport.getBoundingClientRect();
		const scale = unitsPerPixel();
		return {
			x: view.x + view.width / 2 + (clientX - box.left - box.width / 2) * scale,
			y: view.y + view.height / 2 + (clientY - box.top - box.height / 2) * scale,
		};
	};

	const zoomAround = (factor: number, clientX: number, clientY: number) => {
		const width = clamp(view.width / factor, full.width / MAX_ZOOM, full.width);
		const applied = view.width / width;
		const anchor = mapPoint(clientX, clientY);
		view = {
			x: anchor.x - (anchor.x - view.x) / applied,
			y: anchor.y - (anchor.y - view.y) / applied,
			width,
			height: view.height / applied,
		};
		keepInside();
		apply();
	};

	const keepInside = () => {
		view.x = clamp(view.x, full.x - view.width / 2, full.x + full.width - view.width / 2);
		view.y = clamp(view.y, full.y - view.height / 2, full.y + full.height - view.height / 2);
	};

	const centre = () => {
		const box = viewport.getBoundingClientRect();
		return [box.left + box.width / 2, box.top + box.height / 2] as const;
	};

	panel.querySelector("[data-zoom=in]")!.addEventListener("click", () => zoomAround(1.6, ...centre()));
	panel.querySelector("[data-zoom=out]")!.addEventListener("click", () => zoomAround(1 / 1.6, ...centre()));
	panel.querySelector("[data-zoom=reset]")!.addEventListener("click", () => {
		view = { ...start };
		apply();
	});

	viewport.addEventListener(
		"wheel",
		(event) => {
			// The wheel scrolls the page, unless the map is zoomed in or Ctrl/⌘ is held (as a trackpad pinch does)
			if (!event.ctrlKey && !event.metaKey && !viewport.classList.contains("is-zoomed")) return;
			event.preventDefault();
			zoomAround(Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.002)), event.clientX, event.clientY);
		},
		{ passive: false },
	);

	viewport.addEventListener("dblclick", (event) => zoomAround(2, event.clientX, event.clientY));

	// Dragging pans; two fingers pinch to zoom; a press that barely moves is a tap
	const pointers = new Map<number, { x: number; y: number }>();
	let travelled = 0;
	let pinchDistance = 0;

	viewport.addEventListener("pointerdown", (event) => {
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		viewport.setPointerCapture(event.pointerId);
		if (pointers.size === 1) travelled = 0;
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			pinchDistance = distanceBetween(a, b);
		}
	});

	viewport.addEventListener("pointermove", (event) => {
		const last = pointers.get(event.pointerId);
		if (!last) {
			if (event.pointerType === "mouse") showFor(event.target, event.clientX, event.clientY, viewport, tooltip);
			return;
		}
		const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
		pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		travelled += Math.hypot(dx, dy);
		if (pointers.size === 1 && travelled > TAP_SLOP) {
			viewport.classList.add("is-dragging");
			hideTooltip(tooltip);
			const scale = unitsPerPixel();
			view.x -= dx * scale;
			view.y -= dy * scale;
			keepInside();
			apply();
		}
		if (pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			const distance = distanceBetween(a, b);
			if (pinchDistance > 0) zoomAround(distance / pinchDistance, (a.x + b.x) / 2, (a.y + b.y) / 2);
			pinchDistance = distance;
			travelled = Infinity;
		}
	});

	const release = (event: PointerEvent) => {
		if (!pointers.delete(event.pointerId)) return;
		if (pointers.size === 0) {
			viewport.classList.remove("is-dragging");
			if (travelled <= TAP_SLOP && event.type === "pointerup") {
				const target = document.elementFromPoint(event.clientX, event.clientY);
				if (!showFor(target, event.clientX, event.clientY, viewport, tooltip, { pinned: true })) hideTooltip(tooltip);
			}
		}
		if (pointers.size < 2) pinchDistance = 0;
	};
	viewport.addEventListener("pointerup", release);
	viewport.addEventListener("pointercancel", release);
	viewport.addEventListener("pointerleave", (event) => {
		if (event.pointerType === "mouse" && !tooltip.dataset.pinned) hideTooltip(tooltip);
	});

	apply();
}

/** Shows what's under the pointer: a station's name, or a ridden stretch's stations. False if nothing */
function showFor(
	target: EventTarget | null,
	clientX: number,
	clientY: number,
	viewport: HTMLElement,
	tooltip: HTMLElement,
	{ pinned = false } = {},
) {
	if (!pinned && tooltip.dataset.pinned) return true;
	const element = target instanceof Element ? target : null;
	const station = element?.closest<SVGGElement>(".station");
	const segment = element?.closest<SVGGElement>(".segment");
	const line = element?.closest<SVGGElement>(".line");

	viewport.querySelectorAll(".is-active").forEach((active) => active.classList.remove("is-active"));
	if (station) {
		tooltip.replaceChildren(textElement("strong", station.dataset.name!));
		if (station.dataset.codes) tooltip.appendChild(textElement("span", station.dataset.codes, "metro-codes"));
	} else if (segment) {
		const stations = segment.dataset.stations!.split("|");
		tooltip.replaceChildren(
			textElement("strong", segment.dataset.line!),
			textElement("span", `${stations.length} stations`, "metro-codes"),
			stationList(stations),
		);
		segment.classList.add("is-active");
	} else if (line) {
		tooltip.replaceChildren(textElement("span", line.dataset.line!, "metro-line-name"));
	} else {
		if (!pinned) hideTooltip(tooltip);
		return false;
	}
	if (pinned) tooltip.dataset.pinned = "true";
	else delete tooltip.dataset.pinned;
	placeTooltip(tooltip, clientX, clientY);
	return true;
}

function placeTooltip(tooltip: HTMLElement, clientX: number, clientY: number) {
	tooltip.hidden = false;
	const container = tooltip.offsetParent?.getBoundingClientRect() ?? new DOMRect();
	const { width, height } = tooltip.getBoundingClientRect();
	const gap = 14;
	let left = clientX - container.left + gap;
	let top = clientY - container.top + gap;
	if (left + width > container.width) left = Math.max(0, clientX - container.left - width - gap);
	if (top + height > container.height) top = Math.max(0, clientY - container.top - height - gap);
	tooltip.style.translate = `${left}px ${top}px`;
}

function hideTooltip(tooltip: HTMLElement) {
	tooltip.hidden = true;
	delete tooltip.dataset.pinned;
	tooltip.parentElement?.querySelectorAll(".is-active").forEach((active) => active.classList.remove("is-active"));
}

function textElement(tag: string, content: string, className?: string) {
	const element = document.createElement(tag);
	element.textContent = content;
	if (className) element.className = className;
	return element;
}

function stationList(items: string[]) {
	const element = document.createElement("ol");
	element.className = "metro-stations";
	for (const item of items) element.appendChild(textElement("li", item));
	return element;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const distanceBetween = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
