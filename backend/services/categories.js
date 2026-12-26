const names = [
  "Queue",
  "Swap",
  "Billing",
  "Appointment",
  "Rewards",
  "Subscription",
  "Announcement",
];
const expression =
  "CASE WHEN message LIKE 'News · %' THEN 'Announcement' WHEN message LIKE 'Swap %' THEN 'Swap' WHEN message LIKE 'Invoice %' THEN 'Billing' WHEN message LIKE '%Appointment%' THEN 'Appointment' WHEN message LIKE '% points' OR message LIKE '%Reward #%' THEN 'Rewards' WHEN message LIKE '%Subscription%' THEN 'Subscription' ELSE 'Queue' END";
module.exports = { names, expression };
