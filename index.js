const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

// --- Dahili Veri Havuzu Yönetimi ---
const BACKUP_FILE = path.join(__dirname, 'internal_vault.json');
let appState = {
    tokens: [],      // Bot Token Havuzu
    messages: [],    // Gönderilecek Mesaj Kuyruğu
    delay: 5000      // Gönderim Hızı (ms)
};

function loadStateFromDisk() {
    try {
        if (fs.existsSync(BACKUP_FILE)) {
            appState = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
            console.log("Veriler dahili yedekten başarıyla yüklendi.");
        }
    } catch (e) {
        console.error("Yedek yükleme hatası:", e.message);
    }
}

function saveStateToDisk() {
    try {
        fs.writeFileSync(BACKUP_FILE, JSON.stringify(appState, null, 2));
    } catch (e) {
        console.error("Veri kaydetme hatası:", e.message);
    }
}

loadStateFromDisk();

// --- Telegram API Yardımcı Fonksiyonları ---
async function tgRequest(token, method, body) {
    const url = `https://api.telegram.org/bot${token}/${method}`;
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return await response.json();
}

// --- Web Arayüzü (Sade Metalik Tasarım) ---
app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html lang="tr">
    <head>
        <meta charset="UTF-8">
        <title>TG Multi-Token Auto Sender</title>
        <script src="/socket.io/socket.io.js"></script>
        <style>
            body {
                background: linear-gradient(135deg, #2c3e50, #bdc3c7);
                color: #fff;
                font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
                margin: 0; padding: 20px;
                display: flex; justify-content: center;
            }
            .container {
                background: linear-gradient(145deg, #1e272e, #2f3640);
                border: 1px solid #718093;
                box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.37);
                border-radius: 12px;
                padding: 25px; width: 100%; max-width: 900px;
            }
            h1 { text-align: center; color: #dcdde1; text-shadow: 1px 1px 2px #000; margin-top:0; letter-spacing: 2px;}
            .panel { background: #2f3640; border: 1px solid #487eb0; padding: 15px; margin-bottom: 20px; border-radius: 6px; }
            h3 { margin-top: 0; color: #00a8ff; border-bottom: 1px solid #487eb0; padding-bottom: 5px; }
            label { display: block; margin-bottom: 5px; color: #f5f6fa; font-weight: bold;}
            input, textarea, button { width: 100%; padding: 10px; margin-bottom: 10px; border-radius: 4px; border: 1px solid #718093; background: #353b48; color: #fff; box-sizing: border-box;}
            button { background: linear-gradient(to bottom, #718093, #2f3640); color: white; cursor: pointer; font-weight: bold; transition: 0.2s;}
            button:hover { background: linear-gradient(to bottom, #00a8ff, #487eb0); }
            .flex-group { display: flex; gap: 10px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; background: #22272e;}
            th, td { border: 1px solid #718093; padding: 10px; text-align: left; }
            th { background: #353b48; color: #dcdde1; }
            tr:nth-child(even) { background: #2f3640; }
            .list-box { max-height: 150px; overflow-y: auto; background: #1c2128; padding: 10px; border-radius: 4px; border: 1px solid #487eb0; margin-bottom: 10px;}
            .list-item { display: flex; justify-content: space-between; align-items: center; padding: 5px 0; border-bottom: 1px solid #2f3640;}
            .list-item:last-child { border-bottom: none; }
            .del-btn { width: auto; margin: 0; padding: 4px 8px; background: #c23616; border: none;}
        </style>
    </head>
    <body>
        <div class="container">
            <h1>TG AUTO SENDER PRO</h1>
            
            <div class="panel">
                <h3>Token Havuzu (İstediğin Kadar Bot Ekle)</h3>
                <div class="flex-group">
                    <input type="text" id="token-input" placeholder="Bot Token girin...">
                    <button style="width:150px" onclick="addToken()">Token Ekle</button>
                </div>
                <div class="list-box" id="token-list"></div>
            </div>

            <div class="panel">
                <h3>Hız ve Gecikme Ayarı</h3>
                <label>Mesaj Başına Bekleme Süresi (Milisaniye - Örn: 3000 = 3sn):</label>
                <div class="flex-group">
                    <input type="number" id="delay-input" placeholder="Gecikme (ms)">
                    <button style="width:150px" onclick="updateDelay()">Güncelle</button>
                </div>
            </div>

            <div class="panel">
                <h3>Mesaj Havuzuna Ekle</h3>
                <input type="text" id="chat-id-input" placeholder="Hedef Chat ID / Kanal ID (Örn: -100xxxxxxxxxx veya Kullanıcı ID)">
                <textarea id="message-input" rows="3" placeholder="Gönderilecek Mesaj..."></textarea>
                <button onclick="addMessage()">Havuza / Kuyruğa Ekle</button>
            </div>

            <div class="panel">
                <h3>Mesaj Havuzu (Sıradaki Mesajlar)</h3>
                <div style="overflow-x:auto;">
                    <table>
                        <thead>
                            <tr>
                                <th>Sıra</th>
                                <th>Hedef Chat ID</th>
                                <th>Mesaj</th>
                                <th>İşlem</th>
                            </tr>
                        </thead>
                        <tbody id="message-table"></tbody>
                    </table>
                </div>
            </div>
        </div>

        <script>
            const socket = io();

            socket.on('initData', (data) => {
                document.getElementById('delay-input').value = data.delay;
                renderTokens(data.tokens);
                renderMessages(data.messages);
            });

            socket.on('updateData', (data) => {
                renderTokens(data.tokens);
                renderMessages(data.messages);
            });

            function renderTokens(tokens) {
                const box = document.getElementById('token-list');
                box.innerHTML = tokens.length === 0 ? '<div style="color:#7f8c8d">Havuzda token yok.</div>' : '';
                tokens.forEach((t, index) => {
                    box.innerHTML += \`
                        <div class="list-item">
                            <span style="font-family:monospace; font-size:0.9em;">\${t.substring(0, 15)}...********</span>
                            <button class="del-btn" onclick="deleteToken(\${index})">Sil</button>
                        </div>
                    \`;
                });
            }

            function renderMessages(messages) {
                const tbody = document.getElementById('message-table');
                tbody.innerHTML = messages.length === 0 ? '<tr><td colspan="4" style="text-align:center; color:#7f8c8d;">Kuyruk boş.</td></tr>' : '';
                messages.forEach((msg, index) => {
                    tbody.innerHTML += \`
                        <tr>
                            <td>\${index + 1}</td>
                            <td>\${msg.chatId}</td>
                            <td>\${msg.text}</td>
                            <td><button class="del-btn" onclick="deleteMessage(\${index})">Kaldır</button></td>
                        </tr>
                    \`;
                });
            }

            function addToken() {
                const token = document.getElementById('token-input').value.trim();
                if(!token) return alert('Lütfen geçerli bir token girin!');
                socket.emit('addToken', token);
                document.getElementById('token-input').value = '';
            }

            function deleteToken(index) {
                socket.emit('deleteToken', index);
            }

            function addMessage() {
                const chatId = document.getElementById('chat-id-input').value.trim();
                const text = document.getElementById('message-input').value.trim();
                if(!chatId || !text) return alert('Lütfen tüm alanları doldurun!');
                socket.emit('addMessage', { chatId, text });
                document.getElementById('chat-id-input').value = '';
                document.getElementById('message-input').value = '';
            }

            function deleteMessage(index) {
                socket.emit('deleteMessage', index);
            }

            function updateDelay() {
                const delay = parseInt(document.getElementById('delay-input').value);
                if(isNaN(delay) || delay < 500) return alert('Gecikme en az 500ms olmalıdır.');
                socket.emit('updateDelay', delay);
                alert('Hız ayarı güncellendi.');
            }
        </script>
    </body>
    </html>
    `);
});

// --- Socket.io Olayları ---
io.on('connection', (socket) => {
    socket.emit('initData', appState);

    socket.on('addToken', (token) => {
        if (!appState.tokens.includes(token)) {
            appState.tokens.push(token);
            saveStateToDisk();
            io.emit('updateData', appState);
        }
    });

    socket.on('deleteToken', (index) => {
        appState.tokens.splice(index, 1);
        saveStateToDisk();
        io.emit('updateData', appState);
    });

    socket.on('addMessage', (msg) => {
        appState.messages.push(msg);
        saveStateToDisk();
        io.emit('updateData', appState);
    });

    socket.on('deleteMessage', (index) => {
        appState.messages.splice(index, 1);
        saveStateToDisk();
        io.emit('updateData', appState);
    });

    socket.on('updateDelay', (newDelay) => {
        appState.delay = newDelay;
        saveStateToDisk();
    });
});

// --- Sonsuz Döngü ve Gönderim Mekanizması ---
let tokenIndex = 0; // Token havuzunda sırayla dönmek için vites göstergesi

async function sendLoop() {
    while (true) {
        if (appState.messages.length > 0 && appState.tokens.length > 0) {
            // Sıradaki mesajı ve sıradaki tokenı seç (Round-Robin mantığı)
            const currentJob = appState.messages[0];
            const currentToken = appState.tokens[tokenIndex];

            // Bir sonraki mesaj için token indeksini kaydır (Havuz döngüsü)
            tokenIndex = (tokenIndex + 1) % appState.tokens.length;

            try {
                // 1. "typing" (Yazıyor...) Efektini tetikle
                await tgRequest(currentToken, 'sendChatAction', {
                    chat_id: currentJob.chatId,
                    action: 'typing'
                });

                // Gerçekçi yazma simülasyonu süresi (2 saniye bekler)
                await new Promise(resolve => setTimeout(resolve, 2000));

                // 2. Asıl mesajı gönder
                const result = await tgRequest(currentToken, 'sendMessage', {
                    chat_id: currentJob.chatId,
                    text: currentJob.text
                });

                if (result.ok) {
                    console.log(`[BAŞARILI] Mesaj iletildi. Chat: ${currentJob.chatId}`);
                } else {
                    console.error(`[TG HATASI] Bot hata döndürdü: ${result.description}`);
                }

                // Gönderim başarılı olsun ya da olmasın, kuyruğu tıkanmaması için sıradaki mesajı eliyoruz
                appState.messages.shift();
                saveStateToDisk();
                io.emit('updateData', appState);

            } catch (err) {
                console.error("[BAĞLANTI HATASI] Telegram API'ye erişilemedi:", err.message);
                appState.messages.shift();
                saveStateToDisk();
                io.emit('updateData', appState);
            }
        }

        // Kullanıcının panelden belirlediği süre boyunca döngüyü uyut (Asla durmaz)
        await new Promise(resolve => setTimeout(resolve, appState.delay || 5000));
    }
}

// Sunucuyu ve Döngüyü Başlat
server.listen(PORT, () => {
    console.log(`Telegram Auto Sender port ${PORT} üzerinde aktif.`);
    sendLoop();
});

// --- RENDER AUTO KEEP-ALIVE (Kesintisiz Uyanık Tutma) ---
setInterval(async () => {
    const myUrl = process.env.RENDER_EXTERNAL_URL; 
    
    if (myUrl) {
        try {
            // Render uyku modunu kırmak için 3 farklı varyasyonla dış bağlantıya istek atar
            await fetch(myUrl);
            await fetch(`${myUrl}/`);
            await fetch(`${myUrl}?keepalive=true`);
        } catch (e) {
            // Hataları sessizce yut
        }
    }
}, 7000);
