/**
 * Follows the open editor's unsaved values. EmDash gives panels no change
 * events, so this checks the draft's revision now and then; it's cheap, and
 * catches changes from the form, other panels and saves alike.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import * as React from "react";

type EditorDraft = NonNullable<ContentEditorPanelContext["editorDraft"]>;
type DraftSnapshot = ReturnType<EditorDraft["get"]>;

const CHECK_EVERY_MS = 500;

export function useDraftSnapshot(editorDraft: EditorDraft | undefined): DraftSnapshot | undefined {
	const [snapshot, setSnapshot] = React.useState(() => editorDraft?.get());

	React.useEffect(() => {
		if (!editorDraft) return;
		const refresh = () => {
			const latest = editorDraft.get();
			setSnapshot((shown) =>
				shown?.revision === latest.revision && shown.readOnly === latest.readOnly ? shown : latest,
			);
		};
		refresh();
		const timer = window.setInterval(refresh, CHECK_EVERY_MS);
		return () => window.clearInterval(timer);
	}, [editorDraft]);

	return snapshot;
}
