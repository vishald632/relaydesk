// Owner-only aggregate reporting. Nothing here changes subscriptions or sends requests to Razorpay.
// All monetary values are integer paise; recorded live receipts are not a bank settlement ledger.
export async function ownerBusinessMetrics(readFirst,now){
  const row=await readFirst(`WITH
    refunds AS (
      SELECT payment_id,SUM(amount_minor) AS total FROM razorpay_refunds WHERE mode='live' GROUP BY payment_id
    ),
    receipts AS (
      SELECT p.id,p.checkout_id,p.amount_minor,p.cycle_end,p.access_applied,r.workspace_id,r.billing_interval,
        MIN(p.amount_minor,MAX(0,COALESCE(f.total,0))) AS refunded
      FROM razorpay_payments p JOIN razorpay_subscriptions r ON r.id=p.checkout_id AND r.mode=p.mode
      LEFT JOIN refunds f ON f.payment_id=p.id
      WHERE p.mode='live' AND r.workspace_id<>'global' AND r.plan_id<>'pilot_inr1'
    ),
    current_receipts AS (
      SELECT p.*,r.status AS provider_status,r.cancel_scheduled,r.billing_cycles,
        ROW_NUMBER() OVER(PARTITION BY p.workspace_id ORDER BY p.cycle_end DESC,p.id DESC) AS rank
      FROM receipts p JOIN razorpay_subscriptions r ON r.id=p.checkout_id
      JOIN workspaces w ON w.id=p.workspace_id
      JOIN workspace_subscriptions s ON s.workspace_id=w.id
      WHERE p.access_applied=1 AND p.amount_minor>p.refunded AND p.cycle_end>?
        AND p.cycle_end=r.paid_through AND s.revision=r.license_revision AND s.plan_id=r.plan_id
        AND s.status='active' AND s.expires_at>? AND w.status='active' AND s.plan_id<>'trial_7d_v2'
    ),
    recurring AS (
      SELECT * FROM current_receipts c WHERE rank=1 AND provider_status='active' AND cancel_scheduled=0 AND billing_cycles>1
        AND (SELECT COUNT(DISTINCT p.cycle_end) FROM receipts p WHERE p.checkout_id=c.checkout_id AND p.access_applied=1)<billing_cycles
    ),
    matured_trials AS (
      SELECT DISTINCT workspace_id FROM subscription_events
      WHERE workspace_id<>'global' AND action='subscription.email_verified' AND created_at<=?
        AND CASE WHEN json_valid(detail_json) THEN json_extract(detail_json,'$.planId') END='trial_7d_v2'
    )
    SELECT
      (SELECT COUNT(*) FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id
        WHERE w.id<>'global' AND w.status='active' AND s.status='active' AND s.plan_id='trial_7d_v2' AND s.expires_at>?) AS activeTrials,
      (SELECT COUNT(*) FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id
        WHERE w.id<>'global' AND w.status='active' AND s.status='active' AND s.plan_id<>'trial_7d_v2' AND s.expires_at>?) AS activeNonTrial,
      (SELECT COUNT(*) FROM current_receipts WHERE rank=1) AS verifiedPaid,
      (SELECT COUNT(*) FROM recurring) AS recurringCustomers,
      (SELECT COALESCE(SUM(CASE WHEN billing_interval='year' THEN amount_minor ELSE amount_minor*12 END),0) FROM recurring) AS annualizedRunRateMinor,
      (SELECT COALESCE(SUM(amount_minor),0) FROM receipts) AS recordedGrossMinor,
      (SELECT COALESCE(SUM(refunded),0) FROM receipts) AS recordedRefundsMinor,
      (SELECT COUNT(*) FROM receipts WHERE access_applied=0 AND amount_minor>refunded) AS paymentsNeedingReview,
      (SELECT COUNT(DISTINCT workspace_id) FROM razorpay_subscriptions WHERE mode='live' AND workspace_id<>'global'
        AND plan_id<>'pilot_inr1' AND status IN ('pending','halted','review')) AS billingAttention,
      (SELECT COUNT(*) FROM matured_trials) AS maturedTrials,
      (SELECT COUNT(*) FROM matured_trials t WHERE EXISTS(SELECT 1 FROM receipts p WHERE p.workspace_id=t.workspace_id
        AND p.access_applied=1 AND p.amount_minor>p.refunded)) AS convertedTrials,
      (SELECT COUNT(*) FROM devices d JOIN workspaces w ON w.id=d.workspace_id
        WHERE d.workspace_id<>'global' AND w.status='active' AND d.revoked_at IS NULL) AS registeredDevices,
      (SELECT COUNT(*) FROM devices d JOIN workspaces w ON w.id=d.workspace_id
        WHERE d.workspace_id<>'global' AND w.status='active' AND d.revoked_at IS NULL AND d.last_seen_at>? AND d.last_seen_at<=?) AS onlineDevices
  `,now,now,now-7*86400000,now,now,now-30000,now);
  const keys=['activeTrials','activeNonTrial','verifiedPaid','recurringCustomers','annualizedRunRateMinor','recordedGrossMinor','recordedRefundsMinor','paymentsNeedingReview','billingAttention','maturedTrials','convertedTrials','registeredDevices','onlineDevices'];
  const data=Object.fromEntries(keys.map(key=>[key,Number(row?.[key]||0)]));
  return {...data,otherActive:Math.max(0,data.activeNonTrial-data.verifiedPaid),
    monthlyRunRateMinor:Math.round(data.annualizedRunRateMinor/12),
    recordedNetMinor:data.recordedGrossMinor-data.recordedRefundsMinor,
    trialConversionPercent:data.maturedTrials?Math.round(data.convertedTrials/data.maturedTrials*1000)/10:null,
    currency:'INR'};
}
