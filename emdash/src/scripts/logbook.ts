/**
 * Motion and maps for the logbook pages:
 * - [data-reveal] elements appear as they're scrolled to, and any
 *   [data-count] numbers inside count up to their value
 * - figure[data-svg-map] loads its SVG map when it's near the viewport, then:
 *   - data-variant="timeline": the world fills in country by country, year by
 *     year, with [data-timeline] controls to scrub or replay it
 *   - data-variant="flights": flight paths draw themselves across the world
 * - [data-stop-line] lines of stops have their names stacked so none overlap
 * - anything with a data-label (an area on a map, a flight, a day walked, a
 *   month's visits) shows it in a tooltip as soon as it's pointed at or tapped
 *
 * The server renders every number and the final state, so without this
 * script (or for readers who prefer less motion) nothing is missing.
 */

const COUNT_DURATION_MS = 1400;
const YEAR_STEP_MS = 650;

const prefersLessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function startLogbook(root: HTMLElement | null) {
	if (!root) return;
	const motion = !prefersLessMotion();
	if (motion) root.classList.add("has-motion");
	revealOnScroll(root, motion);
	loadSvgMaps(root, motion);
	stackStopNames(root);
	showLabelsOnHover(root);
}

function revealOnScroll(root: HTMLElement, motion: boolean) {
	const elements = root.querySelectorAll<HTMLElement>("[data-reveal]");
	if (!motion) {
		for (const element of elements) element.classList.add("is-revealed");
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				observer.unobserve(entry.target);
				entry.target.classList.add("is-revealed");
				for (const number of entry.target.querySelectorAll<HTMLElement>("[data-count]")) countUp(number);
			}
		},
		{ rootMargin: "0px 0px -10% 0px" },
	);
	for (const element of elements) observer.observe(element);
}

function countUp(element: HTMLElement) {
	const target = Number(element.dataset.count);
	if (!Number.isFinite(target)) return;
	const start = performance.now();
	const step = (now: number) => {
		const progress = Math.min(1, (now - start) / COUNT_DURATION_MS);
		const eased = 1 - (1 - progress) ** 3;
		element.textContent = Math.round(target * eased).toLocaleString("en-GB");
		if (progress < 1) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}

function loadSvgMaps(root: HTMLElement, motion: boolean) {
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				observer.unobserve(entry.target);
				void showSvgMap(entry.target as HTMLElement, root, motion);
			}
		},
		{ rootMargin: "300px 0px" },
	);
	for (const figure of root.querySelectorAll<HTMLElement>("figure[data-svg-map]")) observer.observe(figure);
}

async function showSvgMap(figure: HTMLElement, root: HTMLElement, motion: boolean) {
	const canvas = figure.querySelector<HTMLElement>(".svg-map-canvas");
	const url = figure.dataset.svgMap;
	if (!canvas || !url) return;
	const response = await fetch(url);
	if (!response.ok) return;
	// Our own file, from our own origin
	canvas.innerHTML = await response.text();
	figure.dataset.loaded = "true";

	if (figure.dataset.variant === "timeline") startTimeline(figure, root, motion);
	if (figure.dataset.variant === "flights") drawLines(figure, ".flight", motion);
}

/** Fills the world in year by year, and lets the reader scrub through the years */
function startTimeline(figure: HTMLElement, root: HTMLElement, motion: boolean) {
	const controls = root.querySelector<HTMLElement>("[data-timeline]");
	const slider = controls?.querySelector<HTMLInputElement>("input[type=range]");
	const output = controls?.querySelector<HTMLOutputElement>("output");
	const play = controls?.querySelector<HTMLButtonElement>("button[data-play]");
	if (!controls || !slider || !output || !play) return;

	const marked = [...figure.querySelectorAll<SVGElement>("[data-first]")];
	const [firstYear, lastYear] = [Number(slider.min), Number(slider.max)];
	let timer: number | undefined;

	const showYear = (year: number) => {
		slider.value = String(year);
		const codes = new Set<string>();
		for (const element of marked) {
			const later = Number(element.dataset.first) > year;
			element.classList.toggle("later", later);
			if (!later && element.dataset.code) codes.add(element.dataset.code);
		}
		output.textContent = `By ${year}: ${codes.size} ${codes.size === 1 ? "country" : "countries"}`;
	};

	const stop = () => {
		window.clearInterval(timer);
		timer = undefined;
		play.textContent = "Play";
		play.setAttribute("aria-pressed", "false");
	};

	const start = () => {
		let year = Number(slider.value) >= lastYear ? firstYear : Number(slider.value);
		showYear(year);
		play.textContent = "Pause";
		play.setAttribute("aria-pressed", "true");
		timer = window.setInterval(() => {
			year += 1;
			showYear(Math.min(year, lastYear));
			if (year >= lastYear) stop();
		}, YEAR_STEP_MS);
	};

	controls.hidden = false;
	slider.addEventListener("input", () => {
		stop();
		showYear(Number(slider.value));
	});
	play.addEventListener("click", () => (timer === undefined ? start() : stop()));
	showYear(lastYear);

	// Play it once, the first time the map is in view
	if (!motion) return;
	const observer = new IntersectionObserver(
		([entry]) => {
			if (!entry.isIntersecting) return;
			observer.disconnect();
			showYear(firstYear);
			start();
		},
		{ threshold: 0.5 },
	);
	observer.observe(figure);
}

/** Draws each line (a flight, a train route) from end to end, one after another */
function drawLines(figure: HTMLElement, selector: string, motion: boolean) {
	if (!motion) return;
	const flights = [...figure.querySelectorAll<SVGPathElement>(selector)];
	for (const flight of flights) {
		const length = flight.getTotalLength();
		flight.style.strokeDasharray = `${length}`;
		flight.style.strokeDashoffset = `${length}`;
	}
	const observer = new IntersectionObserver(
		([entry]) => {
			if (!entry.isIntersecting) return;
			observer.disconnect();
			flights.forEach((flight, index) => {
				flight.style.transition = `stroke-dashoffset 1200ms ease-in-out ${index * 35}ms`;
				flight.style.strokeDashoffset = "0";
			});
		},
		{ threshold: 0.4 },
	);
	observer.observe(figure);
}

/** How far the tooltip sits from the pointer, and from the window's edges */
const TOOLTIP_GAP_PX = 12;

/**
 * One tooltip for the whole page, for anything with a data-label, including inside the maps loaded
 * later. It shows at once, unlike the browser's own title tooltip, which waits a second or so and
 * never shows on a phone: there, a tap shows it, and a tap anywhere else hides it.
 */
function showLabelsOnHover(root: HTMLElement) {
	const tooltip = document.createElement("div");
	tooltip.className = "logbook-tooltip";
	tooltip.setAttribute("role", "tooltip");
	tooltip.hidden = true;
	// Outside the page's content, so nothing there (a transform, say) moves what it's fixed to
	document.body.appendChild(tooltip);
	let labelled: Element | null = null;

	const show = (element: HTMLElement | SVGElement, { clientX, clientY }: PointerEvent) => {
		if (element !== labelled) {
			labelled?.classList.remove("is-labelled");
			element.classList.add("is-labelled");
			tooltip.textContent = element.dataset.label ?? "";
			labelled = element;
		}
		tooltip.hidden = false;
		placeTooltip(tooltip, clientX, clientY);
	};
	const hide = () => {
		tooltip.hidden = true;
		labelled?.classList.remove("is-labelled");
		labelled = null;
	};
	const labelledAt = (target: EventTarget | null) =>
		target instanceof Element ? target.closest<HTMLElement | SVGElement>("[data-label]") : null;

	root.addEventListener("pointermove", (event) => {
		if (event.pointerType !== "mouse") return;
		const element = labelledAt(event.target);
		if (element) show(element, event);
		else hide();
	});
	// A finger leaves as soon as it lifts, so only the mouse leaving hides it
	root.addEventListener("pointerleave", (event) => {
		if (event.pointerType === "mouse") hide();
	});
	// A touch that scrolls the page is cancelled, so this is a tap
	root.addEventListener("pointerup", (event) => {
		if (event.pointerType === "mouse") return;
		const element = labelledAt(event.target);
		if (element) show(element, event);
		else hide();
	});
	document.addEventListener("pointerdown", (event) => {
		if (!root.contains(event.target as Node)) hide();
	});
	window.addEventListener("scroll", hide, { passive: true });
}

/** Beside the pointer, below and to the right, unless that would go off the window */
function placeTooltip(tooltip: HTMLElement, clientX: number, clientY: number) {
	const { width, height } = tooltip.getBoundingClientRect();
	const [right, bottom] = [window.innerWidth - TOOLTIP_GAP_PX, window.innerHeight - TOOLTIP_GAP_PX];
	let left = clientX + TOOLTIP_GAP_PX;
	let top = clientY + TOOLTIP_GAP_PX;
	if (left + width > right) left = Math.max(TOOLTIP_GAP_PX, clientX - TOOLTIP_GAP_PX - width);
	if (top + height > bottom) top = Math.max(TOOLTIP_GAP_PX, clientY - TOOLTIP_GAP_PX - height);
	tooltip.style.translate = `${left}px ${top}px`;
}

type Side = "below" | "above";
/** The least space between two names in a row */
const NAME_GAP_PX = 10;

/**
 * Lays out the names along each line of stops so none overlaps another: all in one row below
 * the line when they fit, otherwise alternating below and above, each in the row nearest the
 * line with room for it. Again whenever the line's width changes (a turned phone, a font
 * arriving).
 */
function stackStopNames(root: HTMLElement) {
	const lines = [...root.querySelectorAll<HTMLElement>("[data-stop-line]")];
	const widths = new WeakMap<Element, number>();
	const observer = new ResizeObserver((entries) => {
		for (const { target } of entries) {
			// Stacking changes the line's height, not its width: nothing more to do then
			if (widths.get(target) === target.clientWidth) continue;
			widths.set(target, target.clientWidth);
			stackLine(target as HTMLElement);
		}
	});
	for (const line of lines) observer.observe(line);
	void document.fonts?.ready.then(() => lines.forEach(stackLine));
}

interface StopName {
	stop: HTMLElement;
	label: HTMLElement;
	/** Where its dot is, and where its name would go, in pixels from the line's start */
	dot: number;
	left: number;
	right: number;
}

function stackLine(line: HTMLElement) {
	const names = stopNamesAlong(line);
	const allBelow = placeNames(names, () => "below");
	const fitInOneRow = allBelow.every(({ row }) => row === 0);
	const placed = fitInOneRow ? allBelow : placeNames(names, (index) => (index % 2 === 0 ? "below" : "above"));

	const rows: Record<Side, number> = { below: 0, above: 0 };
	for (const [index, { stop, label, dot, left }] of names.entries()) {
		const { side, row } = placed[index];
		stop.classList.toggle("above", side === "above");
		stop.style.setProperty("--stop-row", String(row));
		label.style.setProperty("--label-offset", `${left - dot}px`);
		label.style.setProperty("--label-shift", "0px");
		rows[side] = Math.max(rows[side], row + 1);
	}
	line.style.setProperty("--rows-above", String(rows.above));
	line.style.setProperty("--rows-below", String(rows.below));
}

/** Each stop's name where it would sit: the ends' flush with the line's ends, the rest centred on their dot */
function stopNamesAlong(line: HTMLElement): StopName[] {
	const { left: lineLeft, width } = line.getBoundingClientRect();
	const stops = [...line.querySelectorAll<HTMLElement>(":scope > li")];
	return stops.flatMap((stop, index) => {
		const label = stop.querySelector<HTMLElement>(".stop-label");
		if (!label) return [];
		const dot = stop.getBoundingClientRect().left - lineLeft;
		const labelWidth = label.offsetWidth;
		const preferred = index === 0 ? 0 : index === stops.length - 1 ? width - labelWidth : dot - labelWidth / 2;
		const left = Math.min(Math.max(preferred, 0), width - labelWidth);
		return [{ stop, label, dot, left, right: left + labelWidth }];
	});
}

/** Puts each name on its side of the line, in the nearest row where it overlaps no other */
function placeNames(names: StopName[], sideOf: (index: number) => Side) {
	const taken: Record<Side, [number, number][][]> = { below: [], above: [] };
	return names.map(({ left, right }, index) => {
		const side = sideOf(index);
		for (let row = 0; ; row++) {
			const inRow = (taken[side][row] ??= []);
			if (inRow.every(([start, end]) => right + NAME_GAP_PX <= start || left >= end + NAME_GAP_PX)) {
				inRow.push([left, right]);
				return { side, row };
			}
		}
	});
}
