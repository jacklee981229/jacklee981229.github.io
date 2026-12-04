// What both dashboard tabs ask Jack's Now editor Worker for, with the pass the palette's "/login" keeps: the snapshot
// his laptop pushes (workers/now/dashboard.js) and his to-dos (workers/now/todos.js). Or, instead, the words the login
// gate shows (DashboardFrame.astro).
import { draftCall, draftPass } from './drafts-api';
import type { Todo } from './dashboard.js';

export interface Loaded {
  snapshot: any;
  /** null when the to-dos couldn't be read, todoError saying why. */
  todos: Todo[] | null;
  projects: string[];
  todoError: string;
}

export async function loadDashboard(): Promise<Loaded | { gate: string }> {
  if (!draftPass()) return { gate: 'Log in first: open the palette and type /login.' };
  const [dash, list] = await Promise.allSettled([draftCall<{ snapshot: any }>('/api/dashboard'), draftCall<{ items: Todo[]; projects: string[] }>('/api/todos')]);
  if (dash.status === 'rejected') return { gate: (dash.reason as { status?: number }).status === 401 ? 'The login ran out: open the palette and type /login again.' : (dash.reason as Error).message };
  if (!dash.value.snapshot) return { gate: 'Nothing has come from the laptop yet.' };
  return {
    snapshot: dash.value.snapshot,
    todos: list.status === 'fulfilled' ? list.value.items : null,
    projects: list.status === 'fulfilled' ? list.value.projects ?? [] : [],
    todoError: list.status === 'rejected' ? (list.reason as Error).message : '',
  };
}
