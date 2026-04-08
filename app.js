const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- MIDDLEWARES (CRUCIALES PARA EL REGISTRO) ---
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- CONFIGURACIÓN DE MONGODB ---
const mongoURI = 'mongodb://localhost:27017/multiversoDB';
mongoose.connect(mongoURI)
    .then(() => console.log("🍃 Conexión exitosa a MongoDB Compass"))
    .catch((err) => console.error("❌ Error al conectar a MongoDB:", err));

// --- MODELOS ---
const Usuario = mongoose.model('Usuario', new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true }
}));

const Voto = mongoose.model('Voto', new mongoose.Schema({
    usuarioId: String,
    lenguaje: String
}));

// --- RUTAS DE AUTENTICACIÓN ---
app.post('/registro', async (req, res) => {
    try {
        const { user, pass } = req.body;
        if (!user || !pass) return res.status(400).json({ success: false, message: "Faltan datos" });

        const passwordHashed = await bcrypt.hash(pass, 10);
        await Usuario.create({ username: user, password: passwordHashed });
        res.json({ success: true, message: "Usuario creado" });
    } catch (error) {
        res.status(400).json({ success: false, message: "El usuario ya existe" });
    }
});

app.post('/login', async (req, res) => {
    try {
        const { user, pass } = req.body;
        const usuarioEncontrado = await Usuario.findOne({ username: user });
        if (usuarioEncontrado && await bcrypt.compare(pass, usuarioEncontrado.password)) {
            res.json({ success: true, username: user });
        } else {
            res.status(401).json({ success: false, message: "Datos incorrectos" });
        }
    } catch (e) {
        res.status(500).json({ success: false, message: "Error en el servidor" });
    }
});

// --- LÓGICA DE SOCKETS ---
const encuesta = {
    pregunta: '¿Cuál es tu lenguaje favorito?',
    opciones: { 'JavaScript': 0, 'Python': 0, 'Java': 0, 'C#': 0, 'PHP': 0 }
};

let movimientosJuego = {};

io.on('connection', (socket) => {
    socket.on('unirse:sala', async (nombreSala) => {
        socket.rooms.forEach(sala => { if (sala !== socket.id) socket.leave(sala); });
        socket.join(nombreSala);

        if (nombreSala === 'sala:encuesta') {
            for (let lang in encuesta.opciones) {
                encuesta.opciones[lang] = await Voto.countDocuments({ lenguaje: lang });
            }
            socket.emit('encuesta:estado', encuesta);
        }
    });

    socket.on('encuesta:votar', async (datos) => {
        const yaVoto = await Voto.findOne({ usuarioId: datos.username });
        if (yaVoto) return socket.emit('encuesta:error', '⚠️ Ya votaste anteriormente.');

        await Voto.create({ usuarioId: datos.username, lenguaje: datos.opcion });
        encuesta.opciones[datos.opcion] = await Voto.countDocuments({ lenguaje: datos.opcion });
        io.to('sala:encuesta').emit('encuesta:resultado', encuesta);
    });

    socket.on('juego:movimiento', (jugada) => {
        movimientosJuego[socket.id] = jugada;
        const jugadores = Object.keys(movimientosJuego);
        if (jugadores.length === 2) {
            const [p1, p2] = jugadores;
            const m1 = movimientosJuego[p1], m2 = movimientosJuego[p2];
            let res = (m1 === m2) ? "¡Empate!" :
                ((m1 === 'piedra' && m2 === 'tijera') || (m1 === 'papel' && m2 === 'piedra') || (m1 === 'tijera' && m2 === 'papel'))
                    ? "¡Ganaste Jugador 1!" : "¡Ganaste Jugador 2!";
            io.to('sala:juego').emit('juego:resultado', { m1, m2, resultado: res });
            movimientosJuego = {};
        } else {
            socket.to('sala:juego').emit('juego:esperando', "El oponente ya eligió...");
        }
    });

    socket.on('chat:enviar', (datos) => {
        io.to('sala:chat').emit('chat:notificar', {
            ...datos,
            hora: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });
    });

    socket.on('reaccion:enviar', (emoji) => {
        io.to('sala:encuesta').emit('reaccion:mostrar', emoji);
    });

    socket.on('disconnect', () => { delete movimientosJuego[socket.id]; });
});

server.listen(3002, () => console.log(`🚀 Servidor en http://localhost:3002`));