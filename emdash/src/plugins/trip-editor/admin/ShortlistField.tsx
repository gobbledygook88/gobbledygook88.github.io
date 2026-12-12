/**
 * Where the `photo_shortlist` field sits in the form: how many photos are set
 * aside, in place of the raw JSON. They're picked in the Photos panel.
 */
import * as React from "react";
import { countOf, shortlistFrom } from "./photo-shortlist";

interface FieldWidgetProps {
	value: unknown;
	label: string;
	id: string;
}

export function ShortlistField({ value, label, id }: FieldWidgetProps) {
	const count = shortlistFrom(value).length;
	return (
		<div className="trip-editor-panel" id={id}>
			<span className="trip-editor-label">{label}</span>
			<p>
				{count === 0 ? "No photos" : countOf(count, "photo")} set aside. Pick photos in the Photos panel.
			</p>
		</div>
	);
}
