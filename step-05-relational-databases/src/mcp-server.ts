import { McpServer } from "@modelcontextprotocol/server";
import { registerAnswerBusinessQuestion } from "./tools/answer-business-question.ts";
import { registerCompareDesigns } from "./tools/compare-designs.ts";
import { registerDescribeSchema } from "./tools/describe-schema.ts";
import { registerListCompanyMembers } from "./tools/list-company-members.ts";

export function createServer(): McpServer {
	const server = new McpServer(
		{
			name: "learn-mcp-step-05",
			version: "1.0.0",
		},
		{
			capabilities: {
				tools: {},
			},
		},
	);

	registerDescribeSchema(server);
	registerAnswerBusinessQuestion(server);
	registerCompareDesigns(server);
	registerListCompanyMembers(server);

	return server;
}
