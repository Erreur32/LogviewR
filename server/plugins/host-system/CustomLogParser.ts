/**
 * Custom Log Parser
 * 
 * Parser for custom logs with user-defined regex patterns
 * Allows users to define their own parsing rules
 */

import { parsableLine } from '../base/ParserUtils.js';
import type { ParsedLogEntry } from '../base/LogSourcePluginInterface.js';
import { parseTimestamp } from './TimestampParser.js';

export interface CustomParserConfig {
    regex: string;
    groups?: {
        timestamp?: number;
        level?: number;
        message?: number;
        [key: string]: number | undefined;
    };
    levelMapping?: Record<string, string>;
}

export class CustomLogParser {
    /**
     * Parse a custom log line using user-defined regex
     * @param line Line to parse
     * @param config Custom parser configuration
     * @returns Parsed log entry or null if parsing fails
     */
    static parseCustomLine(rawLine: string, config: CustomParserConfig): ParsedLogEntry | null {
        const line = parsableLine(rawLine);
        if (line === null) return null;

        if (!config.regex) {
            // No regex provided, return raw message
            return {
                message: line.trim(),
                level: 'info'
            };
        }

        try {
            const regex = new RegExp(config.regex);
            const match = line.match(regex);

            if (!match) {
                // Regex doesn't match, return raw message
                return {
                    message: line.trim(),
                    level: 'info'
                };
            }

            const result: ParsedLogEntry = {
                message: line.trim(),
                level: 'info'
            };

            if (config.groups) {
                this.applyGroups(result, match, config);
            } else {
                // No groups configured, try to extract common patterns
                result.timestamp = this.tryExtractTimestamp(line);
                result.level = this.extractLevelFromMessage(line);
            }

            return result;
        } catch (error) {
            // Invalid regex, return raw message
            console.error(`[CustomLogParser] Invalid regex: ${config.regex}`, error);
            return {
                message: line.trim(),
                level: 'info'
            };
        }
    }

    /** Fills the entry with the groups set by the user: the three known fields, then their own */
    private static applyGroups(result: ParsedLogEntry, match: RegExpMatchArray, config: CustomParserConfig): void {
        for (const [fieldName, groupIndex] of Object.entries(config.groups ?? {})) {
            const value = groupIndex === undefined ? undefined : match[groupIndex];
            if (!value) continue;
            if (fieldName === 'timestamp') result.timestamp = parseTimestamp(value);
            else if (fieldName === 'level') result.level = config.levelMapping?.[value] || this.normalizeLevel(value);
            else if (fieldName === 'message') result.message = value.trim();
            else result[fieldName] = value;
        }
    }

    /**
     * Try to extract timestamp from line
     */
    private static tryExtractTimestamp(line: string): Date | undefined {
        // Try common timestamp formats
        const timestampPatterns = [
            // ISO 8601
            /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?/,
            // Syslog format
            /\w{1,9}\s{1,9}\d{1,2}\s{1,9}\d{1,2}:\d{1,2}:\d{1,2}/,
            // Unix timestamp
            /\d{10,13}/
        ];

        for (const pattern of timestampPatterns) {
            const match = line.match(pattern);
            if (match) {
                // Not new Date(): it reads a syslog date, which has no year, as 2001
                return parseTimestamp(match[0]);
            }
        }

        return undefined;
    }

    /**
     * Extract level from message content
     */
    private static extractLevelFromMessage(message: string): string {
        const lowerMessage = message.toLowerCase();
        
        if (lowerMessage.includes('error') || lowerMessage.includes('err') || lowerMessage.includes('fatal')) {
            return 'error';
        }
        if (lowerMessage.includes('warning') || lowerMessage.includes('warn')) {
            return 'warning';
        }
        if (lowerMessage.includes('debug')) {
            return 'debug';
        }
        
        return 'info';
    }

    /**
     * Normalize level string
     */
    private static normalizeLevel(level: string): string {
        const lowerLevel = level.toLowerCase();
        
        if (lowerLevel.includes('error') || lowerLevel.includes('err') || lowerLevel.includes('fatal') || lowerLevel.includes('critical')) {
            return 'error';
        }
        if (lowerLevel.includes('warning') || lowerLevel.includes('warn')) {
            return 'warning';
        }
        if (lowerLevel.includes('debug') || lowerLevel.includes('trace')) {
            return 'debug';
        }
        if (lowerLevel.includes('info') || lowerLevel.includes('information')) {
            return 'info';
        }
        
        return 'info';
    }
}
