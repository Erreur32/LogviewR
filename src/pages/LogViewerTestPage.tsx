/**
 * Log Viewer Test Page
 * 
 * Minimal test page for testing the log viewer backend
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLogViewerStore, type LogEntry as StoreLogEntry } from '../stores/logViewerStore.js';
import { api } from '../api/client.js';

export function LogViewerTestPage() {
    const { t } = useTranslation();
    const {
        selectedPluginId,
        selectedFileId,
        logs,
        columns,
        isLoading,
        error,
        setSelectedPlugin,
        setSelectedFile,
        setLogs,
        setColumns,
        setLoading,
        setError
    } = useLogViewerStore();

    const [availableFiles, setAvailableFiles] = useState<Array<{
        path: string;
        type: string;
        size: number;
        modified: string;
    }>>([]);
    const [plugins] = useState(['host-system', 'nginx', 'apache', 'npm']);

    // Load available files for selected plugin
    useEffect(() => {
        if (!selectedPluginId) {
            return;
        }

        const loadFiles = async () => {
            try {
                setLoading(true);
                setError(null);

                const response = await api.get<{ files: Array<{ path: string; type: string; size: number; modified: string }> }>(
                    `/api/log-viewer/plugins/${selectedPluginId}/files`
                );
                if (response.success && response.result?.files) {
                    setAvailableFiles(response.result.files);
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : t('logTest.filesFailed'));
            } finally {
                setLoading(false);
            }
        };

        loadFiles();
    }, [selectedPluginId, setLoading, setError]);

    // Load logs for selected file
    useEffect(() => {
        if (!selectedFileId) {
            return;
        }

        const loadLogs = async () => {
            try {
                setLoading(true);
                setError(null);

                const response = await api.get<{ logs: Array<{ parsed: StoreLogEntry }>; columns: string[] }>(
                    `/api/log-viewer/files/${selectedFileId}/logs?maxLines=100`
                );
                if (response.success && response.result) {
                    const data = response.result;
                    if (data.logs) {
                        setLogs(data.logs.map((log) => log.parsed));
                    }
                    if (data.columns) {
                        setColumns(data.columns);
                    }
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : t('logTest.logsFailed'));
            } finally {
                setLoading(false);
            }
        };

        loadLogs();
    }, [selectedFileId, setLogs, setColumns, setLoading, setError]);

    return (
        <div className="p-6">
            <h1 className="text-2xl font-bold mb-4">{t('logTest.title')}</h1>

            {/* Plugin Selection */}
            <div className="mb-4">
                <label className="block mb-2">{t('logTest.plugin')}</label>
                <select
                    value={selectedPluginId || ''}
                    onChange={(e) => setSelectedPlugin(e.target.value || null)}
                    className="border rounded p-2"
                >
                    <option value="">{t('logTest.choosePlugin')}</option>
                    {plugins.map((pluginId) => (
                        <option key={pluginId} value={pluginId}>
                            {pluginId}
                        </option>
                    ))}
                </select>
            </div>

            {/* Files List */}
            {selectedPluginId && (
                <div className="mb-4">
                    <h2 className="text-xl font-semibold mb-2">{t('logTest.files')}</h2>
                    {isLoading ? (
                        <p>{t('common.loading')}</p>
                    ) : availableFiles.length === 0 ? (
                        <p>{t('logTest.noFile')}</p>
                    ) : (
                        <ul className="list-disc list-inside">
                            {availableFiles.map((file, index) => (
                                <li key={index} className="mb-2">
                                    <button
                                        onClick={() => {
                                            // For testing, we'll use the file path directly
                                            // In production, we'd need to create a LogFile entry first
                                            setSelectedFile(index + 1, file.path, file.type);
                                        }}
                                        className="text-blue-600 hover:underline"
                                    >
                                        {file.path} ({file.type})
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            {/* Error Display */}
            {error && (
                <div className="mb-4 p-4 bg-red-100 border border-red-400 text-red-700 rounded">
                    {t('logTest.error', { message: error })}
                </div>
            )}

            {/* Logs Display */}
            {selectedFileId && (
                <div className="mb-4">
                    <h2 className="text-xl font-semibold mb-2">{t('logTest.logs')}</h2>
                    {isLoading ? (
                        <p>{t('common.loading')}</p>
                    ) : logs.length === 0 ? (
                        <p>{t('logTest.noLog')}</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full border-collapse border border-gray-300">
                                <thead>
                                    <tr>
                                        {columns.map((col) => (
                                            <th key={col} className="border border-gray-300 p-2 bg-gray-100">
                                                {col}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {logs.slice(0, 50).map((log, index) => (
                                        <tr key={index}>
                                            {columns.map((col) => (
                                                <td key={col} className="border border-gray-300 p-2">
                                                    {String(log[col] || '')}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="mt-2 text-sm text-gray-600">
                                {t('logTest.shown', { shown: Math.min(50, logs.length), total: logs.length })}
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
