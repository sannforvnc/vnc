alter table wallet_entries drop constraint wallet_entries_check;
alter table wallet_entries add constraint wallet_entries_check check (
 (kind='topup' and amount>0 and invoice is not null and pid is null and aid is null and vps_order is null and account_order is null)
 or (kind='purchase' and amount<0 and invoice is null and pid is not null and aid is null and vps_order is null and account_order is null)
 or (kind='credit' and amount>0 and invoice is null and pid is null and aid is not null and vps_order is null and account_order is null)
 or (kind='debit' and amount<0 and invoice is null and pid is null and aid is not null and vps_order is null and account_order is null and length(trim(note))>0)
 or (vps_order is not null and account_order is null and invoice is null and pid is null and aid is null and ((kind in ('vps','renew') and amount<0) or (kind='refund' and amount>0)))
 or (account_order is not null and vps_order is null and invoice is null and pid is null and aid is null and ((kind='account_purchase' and amount<0) or (kind='account_refund' and amount>0)))
);
