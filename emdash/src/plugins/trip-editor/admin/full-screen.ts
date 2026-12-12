import type * as React from "react";

/** Full-screen dialogs (the waypoint editor, the photo picker). Inline, so it wins over the dialog's own size classes */
export const FULL_SCREEN: React.CSSProperties = {
	width: "100vw",
	maxWidth: "100vw",
	height: "100dvh",
	maxHeight: "100dvh",
	borderRadius: 0,
};
