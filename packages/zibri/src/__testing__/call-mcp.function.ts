import { UUIDUtilities } from '../utilities/uuid.utilities';

// the revision of the protocol whose requests name themselves, so that a call needs no handshake
const REVISION: string = '2026-07-28';

/**
 * What the MCP server answers of a method, as far as the tests read it.
 */
export type McpTestAnswer = {
    /**
     * The tools, of `tools/list`.
     */
    tools?: { name: string }[],
    /**
     * What a tool answered, of `tools/call`: the output of a read tool, the approval request of a write tool.
     */
    structuredContent?: Record<string, unknown> & { approvalRequestId?: string, status?: string },
    /**
     * What a tool answered as text, such as the error of a call refused.
     */
    content?: { type: string, text: string }[],
    /**
     * Whether a tool refused the call.
     */
    isError?: boolean
};

/**
 * Sends a request of a method to the MCP server of a test server, of the revision that needs no handshake.
 * @param baseUrl - The url of the test server, whose MCP controller is at `/mcp`.
 * @param headers - The headers of the caller, such as its api key.
 * @param method - The method, such as `tools/call`.
 * @param params - Its params.
 * @returns The result, empty for an error of the protocol.
 */
export async function callMcp(
    baseUrl: string,
    headers: Record<string, string>,
    method: string,
    params: Record<string, unknown> = {}
): Promise<McpTestAnswer> {
    const res: Response = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
            ...headers,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': REVISION,
            'mcp-method': method,
            ...typeof params['name'] === 'string' ? { 'mcp-name': params['name'] } : {}
        },
        body: JSON.stringify({
            jsonrpc: '2.0',
            id: UUIDUtilities.generate(),
            method,
            params: {
                ...params,
                _meta: {
                    'io.modelcontextprotocol/protocolVersion': REVISION,
                    'io.modelcontextprotocol/clientInfo': { name: 'test-client', version: '1.0.0' },
                    'io.modelcontextprotocol/clientCapabilities': {}
                }
            }
        })
    });
    const answer: { result?: McpTestAnswer } = await res.json() as { result?: McpTestAnswer };
    return answer.result ?? {};
}