/** A dialog that covers the whole screen: the waypoint editor, the photo picker, a photo shown large. */
import { Dialog } from "@cloudflare/kumo";
import type * as React from "react";

/** Inline, so it wins over the dialog's own size classes */
const FULL_SCREEN: React.CSSProperties = {
	width: "100vw",
	maxWidth: "100vw",
	height: "100dvh",
	maxHeight: "100dvh",
	borderRadius: 0,
};

interface FullScreenDialogProps {
	open: boolean;
	onClose: () => void;
	/** Left out when the content shows its own `Dialog.Title` */
	title?: React.ReactNode;
	className?: string;
	children: React.ReactNode;
}

export function FullScreenDialog({ open, onClose, title, className = "trip-editor-dialog", children }: FullScreenDialogProps) {
	return (
		<Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
			<Dialog size="xl" className={className} style={FULL_SCREEN}>
				{title !== undefined && <Dialog.Title>{title}</Dialog.Title>}
				{children}
			</Dialog>
		</Dialog.Root>
	);
}
