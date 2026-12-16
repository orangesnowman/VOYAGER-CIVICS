/**
 * VOYAGER CONSTITUTION — Tool Permission Matrix & Commercial Firewall Enforcement
 * Used at BOTH Gemini Live session setup (functionDeclarations filtering)
 * AND runtime toolCall execution dispatch (defense-in-depth fail-closed guard).
 */

import type { ContextDomain } from './types.js';

export const COMMERCIAL_TOOL_NAMES = [
  'configure_custom_membership',
  'update_commercial_agreements',
  'coordinate_commercial_schedule',
  'schedule_intro_consultation_or_handoff',
  'reset_membership_calculator',
] as const;

export const EDUCATIONAL_AND_PLATFORM_TOOL_NAMES = [
  'map_show_location',
  'map_draw_route',
  'get_current_time',
  'search_web',
  'update_user_progress',
  'google_calendar_book_meeting',
  'update_weekly_availability',
  'update_student_profile',
  'propose_welcome_questionnaire_answer',
  'create_custom_lesson',
  'create_calendar_task',
  'navigate_app_section',
] as const;

export type CommercialToolName = (typeof COMMERCIAL_TOOL_NAMES)[number];
export type EducationalToolName = (typeof EDUCATIONAL_AND_PLATFORM_TOOL_NAMES)[number];
export type VoyagerToolName = CommercialToolName | EducationalToolName;

const COMMERCIAL_TOOL_SET = new Set<string>(COMMERCIAL_TOOL_NAMES);

export function isCommercialTool(toolName: string): boolean {
  return COMMERCIAL_TOOL_SET.has(toolName);
}

/**
 * Domain-to-tool allowlist.
 * Commercial tools are NEVER included in any domain other than CRM_SALES,
 * and even in CRM_SALES they require commercialAllowed === true (server-verified adult 18+).
 */
const DOMAIN_BASE_TOOL_ALLOWLIST: Record<ContextDomain, readonly string[]> = {
  EDUCATION_CHAT: [
    'map_show_location',
    'map_draw_route',
    'get_current_time',
    'search_web',
    'update_user_progress',
    'google_calendar_book_meeting',
    'update_weekly_availability',
    'update_student_profile',
    'propose_welcome_questionnaire_answer',
    'create_custom_lesson',
    'create_calendar_task',
    'navigate_app_section',
  ],
  GUIDED_LESSON: [
    'map_show_location',
    'map_draw_route',
    'get_current_time',
    'search_web',
    'update_user_progress',
    'create_custom_lesson',
    'create_calendar_task',
    'navigate_app_section',
  ],
  ROLEPLAY_SIM: [
    'map_show_location',
    'map_draw_route',
    'get_current_time',
    'search_web',
    'update_user_progress',
    'navigate_app_section',
  ],
  USCIS_CIVICS: [
    'get_current_time',
    'search_web',
    'update_user_progress',
    'create_calendar_task',
    'navigate_app_section',
  ],
  ENGLISH_ASSESSMENT: [
    'get_current_time',
    'update_user_progress',
    'create_custom_lesson',
    'navigate_app_section',
  ],
  PLATFORM_GUIDE: [
    'get_current_time',
    'update_weekly_availability',
    'update_student_profile',
    'propose_welcome_questionnaire_answer',
    'create_calendar_task',
    'navigate_app_section',
  ],
  TEACHER_BRIEFING: [
    'get_current_time',
    'search_web',
    'navigate_app_section',
  ],
  ADMIN_BI: [
    'get_current_time',
    'navigate_app_section',
  ],
  CRM_SALES: [
    'get_current_time',
    'navigate_app_section',
    'google_calendar_book_meeting',
    'configure_custom_membership',
    'update_commercial_agreements',
    'coordinate_commercial_schedule',
    'schedule_intro_consultation_or_handoff',
    'reset_membership_calculator',
  ],
};

export function resolveAllowedToolNames(
  effectiveDomain: ContextDomain,
  commercialAllowed: boolean
): string[] {
  const base = DOMAIN_BASE_TOOL_ALLOWLIST[effectiveDomain] || [];
  return base.filter((toolName) => {
    if (isCommercialTool(toolName)) {
      return effectiveDomain === 'CRM_SALES' && commercialAllowed === true;
    }
    return true;
  });
}

export interface ToolAuthorizationDecision {
  authorized: boolean;
  code: 'OK' | 'COMMERCIAL_TOOL_BLOCKED' | 'TOOL_DOMAIN_BLOCKED';
  reason: string;
}

/**
 * Runtime defense-in-depth authorization guard invoked before EVERY toolCall execution.
 */
export function isToolAuthorizedForSession(params: {
  toolName: string;
  effectiveDomain: ContextDomain;
  commercialAllowed: boolean;
  allowedToolNames?: readonly string[];
}): ToolAuthorizationDecision {
  const { toolName, effectiveDomain, commercialAllowed, allowedToolNames } = params;

  if (isCommercialTool(toolName)) {
    if (effectiveDomain !== 'CRM_SALES' || !commercialAllowed) {
      return {
        authorized: false,
        code: 'COMMERCIAL_TOOL_BLOCKED',
        reason: `Commercial tool '${toolName}' is prohibited in domain '${effectiveDomain}' (commercialAllowed=${commercialAllowed}).`,
      };
    }
  }

  const effectiveAllowlist =
    allowedToolNames ?? resolveAllowedToolNames(effectiveDomain, commercialAllowed);

  if (!effectiveAllowlist.includes(toolName)) {
    return {
      authorized: false,
      code: 'TOOL_DOMAIN_BLOCKED',
      reason: `Tool '${toolName}' is not permitted in active domain '${effectiveDomain}'.`,
    };
  }

  return {
    authorized: true,
    code: 'OK',
    reason: 'Authorized',
  };
}
