const express = require('express');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;

let cache = { data: null, timestamp: 0 };
const CACHE_DURATION = process.env.CACHE_SECONDS ? parseInt(process.env.CACHE_SECONDS) * 1000 : 30000; // default 30s

// Predictor VIP (tương tự trước, tune cho 70-80% target)
function predictNext(sessions) {
  if (sessions.length < 3) return { res: Math.random() > 0.5 ? 'Tài' : 'Xỉu', prob: 50 };

  // Lấy newest first
  const last = sessions[0];
  const last4 = sessions.slice(0, 4).map(s => s.resultTruyenThong === 'TAI' ? 1 : 0);
  while (last4.length < 4) last4.push(0);

  let streak = 1;
  const lastRes = last.resultTruyenThong;
  for (let i = 1; i < sessions.length; i++) {
    if (sessions[i].resultTruyenThong === lastRes) streak++;
    else break;
  }

  // Approx LR + bias
  let probTai = 0.5 +
    last4[0] * 0.12 + last4[1] * 0.08 + last4[2] * 0.22 + last4[3] * -0.15 +
    (streak / 10) * (lastRes === 'TAI' ? -0.35 : 0.35);

  // Streak breaker mạnh
  if (streak >= 4) {
    probTai = lastRes === 'TAI' ? 0.25 : 0.75;
  }

  // Recent bias (last 8)
  if (sessions.length >= 8) {
    const recentTai = sessions.slice(0, 8).filter(s => s.resultTruyenThong === 'TAI').length;
    if (recentTai >= 6) probTai += 0.12;
    if (recentTai <= 2) probTai -= 0.12;
  }

  // Dice trend (nếu có dices)
  if (last.dices && Array.isArray(last.dices)) {
    const sum = last.dices.reduce((a, b) => a + b, 0);
    if (sum > 11) probTai += 0.08;
    if (sum < 8) probTai -= 0.08;
  }

  probTai = Math.max(0.1, Math.min(0.9, probTai));
  const res = probTai > 0.54 ? 'Tài' : 'Xỉu';
  return { res, prob: Math.round(probTai * 100) };
}

async function getLatestData() {
  const now = Date.now();
  if (cache.data && now - cache.timestamp < CACHE_DURATION) {
    return cache.data;
  }

  try {
    const res = await fetch('https://wtxmd52.tele68.com/v1/txmd5/sessions');
    const json = await res.json();

    if (!json.list || !Array.isArray(json.list) || json.list.length === 0) {
      throw new Error('No data');
    }

    const newest = json.list[0]; // newest first
    const prediction = predictNext(json.list);

    const response = {
      phien: newest.id,
      xuc_xac_1: newest.dices ? newest.dices[0] : null,
      xuc_xac_2: newest.dices ? newest.dices[1] : null,
      xuc_xac_3: newest.dices ? newest.dices[2] : null,
      tong: newest.point,
      ket_qua: newest.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu',
      phien_hien_tai: newest.id + 1, // giả định next
      du_doan: prediction.res,
      xac_suat: `${prediction.prob}% ${prediction.res}`,
      streak: json.list.slice(0, 6).map(s => s.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu') // bonus vip
    };

    cache = { data: response, timestamp: now };
    return response;
  } catch (err) {
    console.error('Fetch error:', err);
    return { error: 'Không lấy được dữ liệu từ nguồn', details: err.message };
  }
}

// Route chính (giống link mẫu)
app.get('/api/predict', async (req, res) => {
  const data = await getLatestData();
  res.json(data);
});

// Root để test
app.get('/', (req, res) => {
  res.send('Tài Xỉu MD5 Predictor VIP API đang chạy! Truy cập /api/predict');
});

app.listen(PORT, () => {
  console.log(`Server chạy tại port ${PORT}`);
});