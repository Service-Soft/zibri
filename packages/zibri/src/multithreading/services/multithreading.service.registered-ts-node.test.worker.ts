// Fixture: reports the transpiler of the ts-node this thread compiles TypeScript with, as the process registered it
// through its preload - or none, for a ts-node registered with options of its own on top of it.
import { reportCompletion } from './worker/helpers';

/**
 * Where ts-node keeps what it registered, as ts-node itself reads it.
 */
const REGISTER_INSTANCE: symbol = Symbol.for('ts-node.register.instance');

/**
 * What of a registration of ts-node this fixture reads.
 */
type RegisteredTsNode = {
    // eslint-disable-next-line jsdoc/require-jsdoc
    options: { transpiler?: unknown }
};

const registered: RegisteredTsNode | undefined = (process as NodeJS.Process & Partial<Record<symbol, RegisteredTsNode>>)[REGISTER_INSTANCE];
reportCompletion(registered?.options.transpiler == undefined ? 'none' : 'the one the process registered');