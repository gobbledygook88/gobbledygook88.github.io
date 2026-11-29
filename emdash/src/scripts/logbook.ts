/**
 * Motion and maps for the logbook pages:
 * - [data-reveal] elements appear as they're scrolled to, and any
 *   [data-count] numbers inside count up to their value
 * - figure[data-svg-map] loads its SVG map when it's near the viewport, then:
 *   - data-variant="timeline": the world fills in country by country, year by
 *     year, with [data-timeline] controls to scrub or replay it
 *   - data-variant="flights": flight paths draw themselves across the world
 *   - data-variant="rail": train routes draw themselves along their lines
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
	if (figure.dataset.variant === "rail") drawLines(figure, ".rail", motion);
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
