export function igdbPostOptions(clientId, token, body) {
  return {
    method: 'POST',
    headers: {
      'Client-ID': clientId,
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'text/plain',
    },
    body,
  };
}

export function timeToBeatHours(rows) {
  const hours = {};
  for (const row of rows) {
    hours[row.game_id] = row.normally ? Math.round(row.normally / 3600) : null;
  }
  return hours;
}
