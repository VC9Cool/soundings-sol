// Only the tests use the Apache-2.0 January 2025 reference, with static fee pools.
import {swapQuoteByInputToken} from '@orca-so/whirlpools-core';

export function reference(p) {
  const pool = {
    tickSpacing:p.spacing, feeRate:Number(p.fee), protocolFeeRate:p.protocolFee,
    liquidity:p.liquidity, sqrtPrice:p.sqrt, tickCurrentIndex:p.tick,
    feeGrowthGlobalA:0n, feeGrowthGlobalB:0n, rewardLastUpdatedTimestamp:0n,
    rewardInfos:Array(3).fill({emissionsPerSecondX64:0n,growthGlobalX64:0n})
  };
  const map = new Map(p.ticks.map(t=>[t.tick,t]));
  const arrays = [0,1,2].map(n=>{
    const startTickIndex = p.low+88*n*p.spacing;
    const ticks = Array.from({length:88},(_,j)=>{
      const t = map.get(startTickIndex+j*p.spacing);
      return {initialized:!!t,liquidityNet:t?.net??0n,liquidityGross:t?.gross??0n,feeGrowthOutsideA:0n,feeGrowthOutsideB:0n,rewardGrowthsOutside:[0n,0n,0n]};
    });
    return {startTickIndex,ticks};
  });
  return raw=>swapQuoteByInputToken(raw,true,0,pool,arrays);
}
