// /llms.txt of the control origin. Facts are those of the landing page.
export function buildLlmsTxt(apiOrigin: string): string {
  const origin = apiOrigin.replace(/\/+$/, "");
  return [
    "# Pages Arcana",
    "",
    "> Standalone HTML/CSS artifact publishing and origin-isolated rendering for people and their authorized agents.",
    "",
    "A project of Arcanada, the Laboratory of Autonomous Systems and Technologies (LAST): https://arcanada.ai/en/",
    "",
    "- Stage: Free beta.",
    "- No privacy or confidentiality: visit counting and content processing apply to all published pages.",
    `- How to try it: ${origin}/en/#how-to-use`,
    "- Documentation: https://github.com/Arcanada-one/pages-arcana#readme",
    "- Repository: https://github.com/Arcanada-one/pages-arcana",
    "- Contact: mail@arcanada.ai",
    ""
  ].join("\n");
}
