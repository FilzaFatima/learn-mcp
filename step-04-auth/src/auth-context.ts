import { getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";

export const memberRoleSchema = z.enum(["admin", "member"]);
export type MemberRole = z.infer<typeof memberRoleSchema>;

export const callerContextSchema = z.object({
	userId: z.string().min(1),
	email: z.string().email(),
	name: z.string(),
	organizationId: z.string().min(1),
	role: memberRoleSchema,
});
export type CallerContext = z.infer<typeof callerContextSchema>;

/**
 * Reads the verified caller identity and live company membership attached to
 * the current MCP request via `createMcpHandler(..., { authContext })`.
 */
export function requireCallerContext(): CallerContext {
	const authCtx = getMcpAuthContext();
	const parsed = callerContextSchema.safeParse(authCtx?.props);
	if (!parsed.success) {
		throw new Error("Missing or invalid authenticated MCP caller context.");
	}
	return parsed.data;
}
