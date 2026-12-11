import { describe, expect, it } from "vitest";
import { parseFilterQuery, stringifyFilters } from "@/contexts/MemoFilterContext";
import { buildMemoFilter } from "@/hooks/useMemoFilters";

describe("folder filter factor", () => {
  it("narrows the list to a folder subtree", () => {
    expect(buildMemoFilter({ filters: [{ factor: "folder", value: "folders/abc" }], includePinned: false })).toBe(
      '(folder == "folders/abc")',
    );
  });

  it("combines with other filters", () => {
    const filter = buildMemoFilter({
      filters: [
        { factor: "tagSearch", value: "work" },
        { factor: "folder", value: "folders/abc" },
      ],
      includePinned: false,
    });
    expect(filter).toContain('tag in ["work"]');
    expect(filter).toContain('folder == "folders/abc"');
  });

  it("round-trips through the URL", () => {
    const filters = [{ factor: "folder" as const, value: "folders/abc" }];
    expect(parseFilterQuery(stringifyFilters(filters))).toEqual(filters);
  });
});
