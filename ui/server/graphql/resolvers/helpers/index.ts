import type { Prisma } from "@prisma/client";
import dayjs from "dayjs";
import { skip } from "graphql-resolvers";
import fetch from "node-fetch";
import stripe from "server/stripe";
import { PUBLIC } from "../../../../constants";
import prisma from "../../../prisma";

export * from "./opencollective";

export async function isCollOrGroupAdmin(
  parent,
  { roundId: roundIdArg },
  { user, ss = null }
) {
  if (!user) throw new Error("You need to be logged in");
  if (ss) return skip;

  const roundId = roundIdArg ?? parent.id;

  const roundMember = await getRoundMember({
    userId: user.id,
    roundId,
  });
  let groupMember = null;
  if (!roundMember?.isAdmin) {
    const group = await prisma.group.findFirst({
      where: { rounds: { some: { id: roundId } } },
    });
    groupMember = await getGroupMember({
      userId: user.id,
      groupId: group?.id,
    });
  }

  if (!(roundMember?.isAdmin || groupMember?.isAdmin))
    throw new Error("You need to be admin of the round or the group");
  return skip;
}

export async function isCollAdmin({ roundId, userId, ss }) {
  if (ss) return true;
  if (!userId) {
    return false;
  }
  const roundMember = await getRoundMember({
    userId: userId,
    roundId,
  });
  return !!roundMember?.isAdmin;
}

export async function isAndGetCollMember({
  roundId,
  userId,
  bucketId,
  include,
}: {
  roundId?: string;
  bucketId?: string;
  userId?: string;
  include?: object;
}) {
  let collMember = null;
  if (bucketId) {
    collMember = await prisma.roundMember.findFirst({
      where: { buckets: { some: { id: bucketId } } },
      include,
    });
  } else if (roundId) {
    collMember = await prisma.roundMember.findUnique({
      where: {
        userId_roundId: { userId, roundId },
      },
      include,
    });
  }

  if (!collMember?.isApproved)
    throw new Error("Non existing or non approved round member");

  return collMember;
}

export async function isAndGetCollMemberOrGroupAdmin({
  roundId,
  userId,
  bucketId,
  include,
}: {
  roundId?: string;
  bucketId?: string;
  userId?: string;
  include?: object;
}) {
  let collMember = null;
  let groupMember = null;

  if (bucketId) {
    collMember = await prisma.roundMember.findFirst({
      where: { buckets: { some: { id: bucketId } } },
      include,
    });
  } else if (roundId) {
    collMember = await prisma.roundMember.findUnique({
      where: {
        userId_roundId: { userId, roundId },
      },
      include,
    });
  }
  if (!collMember) {
    groupMember = await prisma.groupMember.findFirst({
      where: { group: { rounds: { some: { id: roundId } } } },
    });
  }

  if (!groupMember?.isAdmin || !collMember?.isApproved)
    throw new Error("Not a round member or an group admin");

  return { collMember, groupMember };
}

export async function getGroupMember({ groupId, userId }) {
  return prisma.groupMember.findUnique({
    where: {
      groupId_userId: { groupId: groupId, userId },
    },
  });
}

export async function getRoundMember({
  roundId,
  userId,
  include,
  bucketId,
}: {
  roundId?: string;
  userId: string;
  include?: object;
  bucketId?: string;
}) {
  let roundMember = null;

  if (bucketId) {
    roundMember = await prisma.roundMember.findFirst({
      where: { round: { buckets: { some: { id: bucketId } } }, userId },
      include,
    });
  } else if (roundId) {
    roundMember = await prisma.roundMember.findUnique({
      where: {
        userId_roundId: { userId, roundId },
      },
      include,
    });
  }
  if (!roundMember?.isApproved) {
    throw new Error("Not a round member ");
  }

  return roundMember;
}

export async function getCurrentGroupAndMember({
  groupId,
  roundId,
  bucketId,
  user,
}: {
  groupId?: string;
  roundId?: string;
  bucketId?: string;
  user?: any;
}) {
  let currentGroup = null;

  const include = {
    ...(user && {
      groupMembers: { where: { userId: user.id }, include: { user: true } },
    }),
    discourse: true,
  };

  if (groupId) {
    currentGroup = await prisma.group.findUnique({
      where: { id: groupId },
      include,
    });
  } else if (roundId) {
    currentGroup = await prisma.group.findFirst({
      where: { rounds: { some: { id: roundId } } },
      include: {
        ...(user && {
          groupMembers: {
            where: { userId: user.id },
          },
        }),
        discourse: true,
      },
    });
  } else if (bucketId) {
    currentGroup = await prisma.group.findFirst({
      where: { rounds: { some: { buckets: { some: { id: bucketId } } } } },
      include,
    });
  }

  const currentGroupMember = currentGroup?.groupMembers?.[0];
  const roundMember = currentGroupMember?.roundMemberships?.[0];
  return { currentGroup, currentGroupMember, roundMember };
}

/** contributions = donations */
export async function bucketTotalContributions(bucket) {
  const contributions = await prisma.contribution.findMany({
    where: { bucketId: bucket.id },
  });
  return contributions.reduce((acc, curr) => acc + curr.amount, 0);

  const {
    _sum: { amount },
  } = await prisma.contribution.aggregate({
    _sum: { amount: true },
    where: {
      bucketId: bucket.id,
    },
  });
  return amount;
}

/** income = existing funding */
export async function bucketIncome(bucket) {
  const budgetItems = await prisma.bucket
    .findUnique({ where: { id: bucket.id } })
    .BudgetItems();

  return budgetItems.reduce(
    (acc, curr) => acc + (curr.type == "INCOME" ? curr.min : 0),
    0
  );
}

export async function bucketMinGoal(bucket) {
  const budgetItems = await prisma.bucket
    .findUnique({ where: { id: bucket.id } })
    .BudgetItems();
  const sumMinExpenses = budgetItems.reduce(
    (acc, curr) => acc + (curr.type == "EXPENSE" ? curr.min : 0),
    0
  );
  return sumMinExpenses > 0 ? sumMinExpenses : 0;
}

export async function bucketMaxGoal(bucket) {
  const budgetItems = await prisma.bucket
    .findUnique({ where: { id: bucket.id } })
    .BudgetItems();
  const sumMaxExpenses = budgetItems.reduce(
    (acc, curr) => acc + (curr.type == "EXPENSE" ? curr.max ?? curr.min : 0),
    0
  );

  return sumMaxExpenses > 0 ? sumMaxExpenses : 0;
}

export function isGrantingOpen(round) {
  const now = dayjs();
  const grantingHasOpened = round.grantingOpens
    ? dayjs(round.grantingOpens).isBefore(now)
    : true;
  const grantingHasClosed = round.grantingCloses
    ? dayjs(round.grantingCloses).isBefore(now)
    : false;
  return grantingHasOpened && !grantingHasClosed;
}

const funded = {
  fundedAt: { not: null },
  canceledAt: null,
  completedAt: null,
  deleted: false,
};

const completed = {
  publishedAt: { not: null },
  completedAt: { not: null },
  deleted: false,
};

const undecided = {
  fundedAt: null,
  completedAt: null,
  canceledAt: null,
  deleted: false,
};

// Limits and funding resets also include approved buckets after the deadline,
// even when they never reached their goal.
export async function getFundingBucketsWhere(
  roundId: string,
): Promise<Prisma.BucketWhereInput> {
  const { hasEnded } = await getRoundFundingStatuses({ roundId });
  const buckets: Prisma.BucketWhereInput[] = [funded, completed];
  if (hasEnded) {
    buckets.push({
      ...undecided,
      publishedAt: { not: null },
      approvedAt: { not: null },
    });
  }
  return { roundId, OR: buckets };
}

export async function getBucketStatusFilters(
  roundId: string,
  userId: string | undefined,
  statuses?: string[],
): Promise<Record<string, Prisma.BucketWhereInput>> {
  const { hasStarted, hasEnded } = await getRoundFundingStatuses({ roundId });
  const member = userId
    ? await prisma.roundMember.findUnique({
        where: { userId_roundId: { userId, roundId } },
        select: { id: true, isModerator: true, isAdmin: true },
      })
    : null;
  const published = { publishedAt: { not: null } };
  let visibility: Prisma.BucketWhereInput = published;
  if (member?.isAdmin || member?.isModerator) {
    visibility = {};
  } else if (member) {
    visibility = {
      OR: [published, { cocreators: { some: { id: member.id } } }],
    };
  }

  // Match Bucket.status without querying contributions for each bucket.
  let partialIds: string[] = [];
  if (
    hasEnded &&
    (!statuses ||
      statuses.includes("IDEA") ||
      statuses.includes("PARTIAL_FUNDING"))
  ) {
    const positiveTotals = await prisma.contribution.groupBy({
      by: ["bucketId"],
      where: { roundId, deleted: null },
      having: { amount: { _sum: { gt: 0 } } },
    });
    partialIds = positiveTotals.map(({ bucketId }) => bucketId);
  }

  const approved = { approvedAt: { not: null } };
  const idea: Prisma.BucketWhereInput = { ...undecided, ...published };
  if (hasEnded) {
    idea.OR = [{ approvedAt: null }, { id: { notIn: partialIds } }];
  } else if (hasStarted) {
    idea.approvedAt = null;
  }

  const filters: Record<string, Prisma.BucketWhereInput> = {
    PENDING_APPROVAL: { ...undecided, publishedAt: null, approvedAt: null },
    IDEA: idea,
    OPEN_FOR_FUNDING:
      hasStarted && !hasEnded
        ? { ...undecided, ...approved }
        : { id: { in: [] } },
    PARTIAL_FUNDING: {
      ...undecided,
      ...published,
      ...approved,
      id: { in: partialIds },
    },
    FUNDED: funded,
    CANCELED: { canceledAt: { not: null }, deleted: false },
    COMPLETED: completed,
  };

  // Keep visibility separate from the OR conditions used to match ideas.
  return Object.fromEntries(
    Object.entries(filters).map(([status, filter]) => [
      status,
      { ...filter, AND: visibility },
    ]),
  );
}

export async function canViewRound({ round, user }) {
  if (round.visibility === "PUBLIC") {
    return true;
  }
  const roundMember = await prisma.roundMember.findUnique({
    where: {
      userId_roundId: {
        userId: user?.id ?? "undefined",
        roundId: round.id,
      },
    },
  });

  if (roundMember?.isApproved) {
    return true;
  } else {
    return false;
  }
}

export async function canViewGroup({ group, user }) {
  try {
    if (group.visibility === PUBLIC) {
      return true;
    }

    const groupMember = await prisma.groupMember.findUnique({
      where: {
        groupId_userId: {
          userId: user?.id ?? "undefined",
          groupId: group?.id,
        },
      },
    });

    return !!groupMember?.isApproved;
  } catch (err) {
    return false;
  }
}

export async function roundMemberBalance(member) {
  if (!member.statusAccountId) return 0;

  // console.time("memberBalanceTransactions");
  // const {
  //   _sum: { amount: debit },
  // } = await prisma.transaction.aggregate({
  //   where: { toAccountId: member.statusAccountId },
  //   _sum: { amount: true },
  // });

  // const {
  //   _sum: { amount: credit },
  // } = await prisma.transaction.aggregate({
  //   where: { fromAccountId: member.statusAccountId },
  //   _sum: { amount: true },
  // });

  // console.timeEnd("memberBalanceTransactions");

  // const debitMinusCredit = debit - credit;

  // console.time("memberBalanceAllocationsAndContributions");

  const {
    _sum: { amount: totalAllocations },
  } = await prisma.allocation.aggregate({
    where: { roundMemberId: member.id },
    _sum: { amount: true },
  });

  const {
    _sum: { amount: totalContributions },
  } = await prisma.contribution.aggregate({
    where: { roundMemberId: member.id, deleted: { not: true } },
    _sum: { amount: true },
  });

  // console.timeEnd("memberBalanceAllocationsAndContributions");

  // if (debitMinusCredit !== (totalAllocations - totalContributions)) {
  //   console.error("Member balance is not adding up");
  // }

  return totalAllocations - totalContributions;
}

export async function getRoundMemberBalance(member) {
  if (!member.statusAccountId)
    return {
      balance: 0,
      roundId: member.roundId,
    };

  const {
    _sum: { amount: totalAllocations },
  } = await prisma.allocation.aggregate({
    where: { roundMemberId: member.id },
    _sum: { amount: true },
  });

  const {
    _sum: { amount: totalContributions },
  } = await prisma.contribution.aggregate({
    where: { roundMemberId: member.id },
    _sum: { amount: true },
  });

  return {
    balance: totalAllocations - totalContributions,
    roundId: member.roundId,
  };
}

/** only call this if you've verified the user is at least a round admin */
export async function stripeIsConnected({ round }) {
  if (!round.stripeAccountId) {
    return false;
  }

  // this seems to take approx 400-700ms
  const account = await stripe.accounts.retrieve(round.stripeAccountId);

  return account.charges_enabled;
}

export async function updateFundedPercentage(bucket) {
  try {
    const total = await bucketTotalContributions(bucket);
    const minGoal = await bucketMinGoal(bucket);
    const income = await bucketIncome(bucket);
    const percentageFunded =
      Math.floor(((total + income) / minGoal) * 10000) / 100;
    return prisma.bucket.update({
      where: { id: bucket.id },
      data: {
        percentageFunded,
      },
    });
  } catch (err) {
    return err;
  }
}

export async function updateContributionsCount(bucket, inc = 1) {
  try {
    return prisma.bucket.update({
      where: { id: bucket.id },
      data: {
        contributionsCount: (bucket.contributionsCount || 0) + inc,
      },
    });
  } catch (err) {
    return err;
  }
}

export const getLanguageProgress = async () => {
  try {
    if (!process.env.CROWDIN_PROJECT_ID) return [];

    const res = await fetch(
      `https://api.crowdin.com/api/v2/projects/${process.env.CROWDIN_PROJECT_ID}/languages/progress`,
      {
        headers: {
          "Content-type": "application/json",
          Authorization: "Bearer " + process.env.CROWDIN_API_TOKEN,
        },
      }
    );
    const { data } = (await res.json()) as any;
    const progress = [];
    data.forEach((lang) => {
      progress.push({
        code: lang.data.languageId.split("-")[0],
        percentage: lang.data.translationProgress,
      });
    });
    return progress;
  } catch (err) {
    return [];
  }
};

export const getBucketStatus = (bucket) => {
  if (bucket.completedAt) return "COMPLETED";
  if (bucket.canceledAt) return "CANCELED";
  if (bucket.fundedAt) return "FUNDED";
  if (bucket.approvedAt) return "OPEN_FOR_FUNDING";
  if (bucket.publishedAt) return "IDEA";
  return "PENDING_APPROVAL";
};

export const isFundingOpen = async ({ roundId }) => {
  const round = await prisma.round.findUnique({ where: { id: roundId } });
  let isOpen = true;
  if (round.grantingOpens) {
    isOpen = round.grantingOpens.getTime() < Date.now();
  }
  if (round.grantingCloses) {
    isOpen = isOpen && round.grantingCloses.getTime() > Date.now();
  }
  return isOpen;
};

export const hasFundingStarted = async ({ roundId }) => {
  try {
    const round = await prisma.round.findUnique({ where: { id: roundId } });
    if (round.grantingOpens) {
      return round.grantingOpens.getTime() < Date.now();
    }
    return true;
  } catch (err) {
    //log error
    return true;
  }
};

export const hasFundingEnded = async ({ roundId }) => {
  try {
    const round = await prisma.round.findUnique({ where: { id: roundId } });
    if (round.grantingCloses) {
      return round.grantingCloses.getTime() < Date.now();
    }
    return false;
  } catch (err) {
    //log error
    return false;
  }
};

export const getRoundFundingStatuses = async ({ roundId }) => {
  try {
    const s = {
      hasStarted: true,
      hasEnded: false,
    };
    const round = await prisma.round.findUnique({ where: { id: roundId } });
    s.hasStarted = round.grantingOpens
      ? round.grantingOpens.getTime() < Date.now()
      : true;
    s.hasEnded = round.grantingCloses
      ? round.grantingCloses.getTime() < Date.now()
      : false;
    return s;
  } catch (err) {
    //log error
  }
};
