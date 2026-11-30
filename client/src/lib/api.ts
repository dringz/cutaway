export * from '@cutaway/runtime';

// Make changes to the shared workbench API typecheck against both build targets.
type ImplementsWorkbench<T extends typeof import('./httpApi')> = T;
export type BrowserWorkbench = ImplementsWorkbench<typeof import('../web/runtime')>;
