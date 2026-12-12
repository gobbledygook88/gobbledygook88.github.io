/**
 * The open editor's unsaved values, as EmDash shares them with panels: what a
 * panel shows, and the fields a panel's full-screen editor changes.
 */
import type { ContentEditorPanelContext } from "@emdash-cms/admin";
import * as React from "react";

export type EditorDraft = NonNullable<ContentEditorPanelContext["editorDraft"]>;
type DraftSnapshot = ReturnType<EditorDraft["get"]>;
export type FormFields = DraftSnapshot["fields"];

const CHECK_EVERY_MS = 500;

/**
 * Follows the draft. EmDash gives panels no change events, so this checks the
 * draft's revision now and then; it's cheap, and catches changes from the
 * form, other panels and saves alike.
 */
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

interface FieldsEditorOptions<Value> {
	/** What the editor edits, from the form's fields */
	read: (fields: FormFields) => Value;
	/** The form fields the edited value goes back into */
	toFields: (value: Value) => Record<string, unknown>;
	/** Shown when the edits can't go back into the form */
	failure: string;
}

export interface FieldsEditing<Value> {
	/** The form's fields as they were when the editor opened */
	fields: FormFields;
	value: Value;
	setValue: React.Dispatch<React.SetStateAction<Value>>;
}

interface Session<Value> {
	fields: FormFields;
	opened: Value;
	value: Value;
}

/**
 * Edits some of the form's fields in an editor that covers the form: reads
 * them when it opens, and puts back the ones that changed when it closes, to
 * be saved as usual. Unchanged fields aren't written: that would still mark
 * the entry changed.
 */
export function useFieldsEditor<Value>(editorDraft: EditorDraft | undefined, options: FieldsEditorOptions<Value>) {
	const [session, setSession] = React.useState<Session<Value>>();
	const [problem, setProblem] = React.useState<string>();

	const setValue = React.useCallback<React.Dispatch<React.SetStateAction<Value>>>((action) => {
		setSession(
			(current) =>
				current && {
					...current,
					value: typeof action === "function" ? (action as (value: Value) => Value)(current.value) : action,
				},
		);
	}, []);

	const open = () => {
		if (!editorDraft) return;
		const { fields } = editorDraft.get();
		const value = options.read(fields);
		setProblem(undefined);
		setSession({ fields, opened: value, value });
	};

	const close = () => {
		if (!editorDraft || !session) return;
		setSession(undefined);
		const changes = changedFields(options.toFields(session.opened), options.toFields(session.value));
		if (changes.length === 0) return;
		// Read the latest revision: the form can't change while the editor covers it
		const { revision } = editorDraft.get();
		const result = editorDraft.patch(changes, { expectedRevision: revision });
		if (!result.ok) setProblem(options.failure);
	};

	const editing: FieldsEditing<Value> | undefined = session && { fields: session.fields, value: session.value, setValue };
	return { editing, open, close, problem };
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
	return Object.entries(after)
		.filter(([field, value]) => JSON.stringify(before[field]) !== JSON.stringify(value))
		.map(([field, value]) => ({ op: "set" as const, field, value }));
}
