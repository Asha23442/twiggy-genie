import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Play, RefreshCw, TerminalSquare } from 'lucide-react';
import { fetchMcpTools, invokeMcpTool } from '../api';
import type { McpCallResponse, McpToolDefinition } from '../types';
import { getDefaultSampleArgs } from '../utils/format';

interface McpExplorerViewProps {
  onOrderOrCartMutated: () => void;
}

export function McpExplorerView({ onOrderOrCartMutated }: McpExplorerViewProps) {
  const [endpoint, setEndpoint] = useState('/mcp');
  const [transport, setTransport] = useState('Streamable HTTP');
  const [tools, setTools] = useState<McpToolDefinition[]>([]);
  const [selectedTool, setSelectedTool] = useState<McpToolDefinition | null>(null);
  const [argsJson, setArgsJson] = useState('{}');
  const [response, setResponse] = useState<McpCallResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTools = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMcpTools();
      setEndpoint(data.endpoint);
      setTransport(data.transport);
      setTools(data.tools);
      if (data.tools.length > 0 && !selectedTool) {
        const first = data.tools[0];
        setSelectedTool(first);
        setArgsJson(JSON.stringify(getDefaultSampleArgs(first.name), null, 2));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to discover MCP tools.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTools();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectTool = (tool: McpToolDefinition) => {
    setSelectedTool(tool);
    setArgsJson(JSON.stringify(getDefaultSampleArgs(tool.name), null, 2));
    setResponse(null);
    setError(null);
  };

  const handleRun = async () => {
    if (!selectedTool) return;
    setError(null);
    let parsedArgs: Record<string, unknown>;
    try {
      const raw = JSON.parse(argsJson || '{}');
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        setError('Arguments must be a JSON object.');
        return;
      }
      parsedArgs = raw as Record<string, unknown>;
    } catch {
      setError('Invalid JSON syntax in arguments.');
      return;
    }

    setRunning(true);
    try {
      const res = await invokeMcpTool(selectedTool.name, parsedArgs);
      setResponse(res);
      if (
        !res.isError &&
        ['add_to_cart', 'update_cart', 'remove_from_cart', 'place_order', 'track_order'].includes(
          selectedTool.name,
        )
      ) {
        onOrderOrCartMutated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute MCP tool.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto workspace-scroll bg-white genie-canvas-aura px-4 sm:px-6 lg:px-10 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-indigo-50/80 via-white to-blue-50/70 border border-slate-200/80">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
              MCP <span className="brand-gradient-text">tool explorer</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Live Streamable HTTP discovery (<span className="font-mono text-indigo-700 font-medium">{endpoint}</span> · {transport} · Bearer auth).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTools()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh tools
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Discovered tools list */}
          <div className="lg:col-span-5 border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="px-4 py-2.5 bg-[#F7F8FB] border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Discovered tools
              </span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {tools.length}
              </span>
            </div>

            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-10 rounded bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : tools.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">
                No tools returned from the MCP endpoint.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {tools.map((tool) => {
                  const active = selectedTool?.name === tool.name;
                  return (
                    <li key={tool.name}>
                      <button
                        type="button"
                        onClick={() => handleSelectTool(tool)}
                        className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                          active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <p
                          className={`font-mono text-xs font-semibold ${
                            active ? 'text-blue-700' : 'text-slate-900'
                          }`}
                        >
                          {tool.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2 leading-snug">
                          {tool.description}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Interactive Tool Runner */}
          <div className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-5 space-y-4">
            {selectedTool ? (
              <>
                <div className="pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <TerminalSquare className="w-4 h-4 text-blue-600 shrink-0" />
                    <h2 className="font-mono text-base font-bold text-slate-900">
                      {selectedTool.name}
                    </h2>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                    {selectedTool.description}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="mcp-args-json"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    JSON arguments
                  </label>
                  <textarea
                    id="mcp-args-json"
                    rows={6}
                    value={argsJson}
                    onChange={(e) => setArgsJson(e.target.value)}
                    spellCheck={false}
                    className="w-full p-3 font-mono text-xs text-slate-800 bg-[#F7F8FB] border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400">
                    Sends JSON-RPC <code className="font-mono">tools/call</code> to <code className="font-mono">/mcp</code>
                  </span>
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => void handleRun()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 rounded-lg shadow-sm shadow-blue-200 transition-all hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {running ? 'Running...' : 'Run tool'}
                  </button>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {response && (
                  <div className="pt-3 border-t border-slate-100 space-y-2 animate-enter">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          response.isError ? 'text-rose-700' : 'text-emerald-700'
                        }`}
                      >
                        {response.isError ? (
                          <AlertCircle className="w-4 h-4" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        {response.isError ? 'Tool returned error' : 'Tool succeeded'}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {response.durationMs}ms
                      </span>
                    </div>
                    <pre className="p-3.5 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11.5px] overflow-x-auto max-h-96 leading-relaxed">
                      {JSON.stringify(response.parsedResult, null, 2)}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500">Select an MCP tool to inspect and run it.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
