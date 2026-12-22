import { beforeEach, describe, expect, it, vi } from "vitest";
import { bucketsPage } from "server/graphql/resolvers/queries/bucket";
import { bucketStatusCount } from "server/graphql/resolvers/types/Round";

const round = { id: "round", grantingCloses: new Date(0) };
const viewer = { user: { id: "member" } };
const db = vi.hoisted(() => ({
  round: { findFirst: vi.fn(), findUnique: vi.fn() },
  roundMember: { findFirst: vi.fn(), findUnique: vi.fn() },
  bucket: { findMany: vi.fn(), count: vi.fn() },
  contribution: { groupBy: vi.fn() },
}));

vi.mock("server/prisma", () => ({ default: db }));
vi.mock("server/stripe", () => ({ default: null }));

async function filtersFor(...status: string[]) {
  await bucketsPage(
    null,
    {
      groupSlug: "coop",
      roundSlug: "test",
      status,
      limit: 10,
      orderBy: "title",
      orderDir: "asc",
      textSearchTerm: null,
      tag: null,
    },
    viewer,
  );
  return db.bucket.findMany.mock.lastCall[0].where.OR;
}

describe("round status filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.round.findFirst.mockResolvedValue(round);
    db.round.findUnique.mockResolvedValue(round);
    db.roundMember.findUnique.mockResolvedValue({ id: "membership" });
    db.contribution.groupBy.mockResolvedValue([{ bucketId: "partial" }]);
    db.bucket.findMany.mockResolvedValue([]);
    db.bucket.count.mockResolvedValue(0);
  });

  it("requires fundedAt even after funding closes", async () => {
    const [funded] = await filtersFor("FUNDED");
    expect(funded).toMatchObject({
      fundedAt: { not: null },
      canceledAt: null,
      completedAt: null,
    });
    expect(db.contribution.groupBy).not.toHaveBeenCalled();
  });

  it("separates ideas from partial funding using active contribution totals", async () => {
    const [idea, partial] = await filtersFor("IDEA", "PARTIAL_FUNDING");
    expect(db.contribution.groupBy).toHaveBeenCalledTimes(1);
    expect(db.contribution.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ["bucketId"],
        where: { roundId: round.id, deleted: null },
        having: { amount: { _sum: { gt: 0 } } },
      }),
    );
    expect(idea).toMatchObject({
      fundedAt: null,
      OR: [{ approvedAt: null }, { id: { notIn: ["partial"] } }],
    });
    expect(partial).toMatchObject({
      publishedAt: { not: null },
      approvedAt: { not: null },
      fundedAt: null,
      id: { in: ["partial"] },
    });
  });

  it("keeps the member's visibility and status conditions in both counts and lists", async () => {
    const conditions = await filtersFor("FUNDED", "IDEA", "PARTIAL_FUNDING");
    const counts = await bucketStatusCount(round, null, viewer);
    expect(counts.PARTIAL_FUNDING).toBe(0);
    expect(conditions[1]).toMatchObject({
      AND: {
        OR: [
          { publishedAt: { not: null } },
          { cocreators: { some: { id: "membership" } } },
        ],
      },
    });
    for (const condition of conditions) {
      expect(db.bucket.count).toHaveBeenCalledWith({
        where: { roundId: round.id, ...condition },
      });
    }
  });

  it("keeps an explicit empty selection empty", async () => {
    expect(await filtersFor()).toEqual([]);
    expect(db.contribution.groupBy).not.toHaveBeenCalled();
  });

  it("keeps funding open until the deadline", async () => {
    db.round.findUnique.mockResolvedValue({ ...round, grantingCloses: null });
    const [open] = await filtersFor("OPEN_FOR_FUNDING");
    expect(open).toMatchObject({ approvedAt: { not: null }, fundedAt: null });
    expect(db.contribution.groupBy).not.toHaveBeenCalled();
  });
});
