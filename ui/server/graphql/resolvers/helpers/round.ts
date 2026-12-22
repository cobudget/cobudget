import prisma from "server/prisma";
import { getFundingBucketsWhere } from ".";

export const isBucketLimitOver = async ({ roundId }) => {
  const round = await prisma.round.findUnique({
    where: {
      id: roundId,
    },
    select: {
      maxFreeBuckets: true,
      group: true,
    },
  });
  const status = round.group?.slug === "c" ? "free" : "paid";

  if (status === "paid") {
    return;
  }

  const currentCount = await prisma.bucket.count({
    where: await getFundingBucketsWhere(roundId),
  });

  const limit = Math.max(
    round.maxFreeBuckets,
    parseInt(
      status === "free"
        ? process.env.MAX_FREE_BUCKETS
        : process.env.MAX_PAID_BUCKETS
    )
  );

  const isLimitOver = currentCount >= limit;

  if (isLimitOver) {
    throw new Error("Free bucket limit over");
  }
};
