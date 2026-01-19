/**
 * Switch Counter - Core Logic
 * 
 * Uses Web Audio API to analyze microphone input and detect loudness peaks
 * resembling a switch click.
 */

// DOM Elements
const toggleBtn = document.getElementById('toggleBtn');
const resetBtn = document.getElementById('resetBtn');
const countValueDisplay = document.getElementById('countValue');
const statusIndicator = document.getElementById('statusIndicator');
const canvas = document.getElementById('audioVisualizer');
const canvasCtx = canvas.getContext('2d');
const sensitivitySlider = document.getElementById('sensitivitySlider');
const sensitivityValue = document.getElementById('sensitivityValue');

// Audio Global Variables
let audioContext;
let analyser;
let microphone;
let isListening = false;
let animationId;

// Detection Configuration
let sensitivity = 0.5; // 0.0 to 1.0 (from slider)
const DEBOUNCE_TIME = 250; // ms
const MIN_THRESHOLD = 0.05; // Base noise floor
let lastClickTime = 0;
let clickCount = 0;

// Initialize
function init() {
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    toggleBtn.addEventListener('click', toggleListening);
    resetBtn.addEventListener('click', resetCount);
    sensitivitySlider.addEventListener('input', updateSensitivity);

    // Load saved settings if any (persistance)
    const savedCount = localStorage.getItem('switch_count');
    if (savedCount) {
        clickCount = parseInt(savedCount, 10);
        updateDisplay(false);
    }
}

function resizeCanvas() {
    canvas.width = canvas.parentElement.offsetWidth;
    canvas.height = canvas.parentElement.offsetHeight;
}

function updateSensitivity(e) {
    const val = e.target.value;
    sensitivityValue.innerText = val + '%';
    // sensitivity slider: 1 (sensitive) -> 100 (less sensitive) ??
    // Actually, user thinks "Sensitivity 100%" means "Detects everything".
    // So 100% should correspond to a LOWER threshold.
    // 0% -> High Threshold (hard to detect)
    // 100% -> Low Threshold (detects whispers)

    // Map 1-100 to Threshold 0.5 - 0.01
    // 100% -> 0.02
    // 50% -> 0.15
    // 1% -> 0.6

    // Let's invert: Higher sensitivity = Lower Threshold
    // Normalized 0-1
    const s = parseInt(val) / 100;

    // Simple mapping: Threshold = 0.6 - (s * 0.58)
    // s=1 (100%) -> 0.02
    // s=0 (0%) -> 0.6
    sensitivity = s;
}

// Simple Helper to calculate current threshold based on sensitivity
function getThreshold() {
    // Inverse relationship: High sensitivity = Low threshold
    // Range: 0.01 (very sensitive) to 0.5 (not sensitive)
    // Slider 100 -> 0.01
    // Slider 1 -> 0.5

    // 100 - 50 = 50. 
    // Linear interpolation
    const sliderVal = parseInt(sensitivitySlider.value);

    // Map [1, 100] to [0.5, 0.02]
    const minVal = 0.02; // very sensitive
    const maxVal = 0.5;  // very hard to trigger

    const t = (sliderVal - 1) / (100 - 1); // 0 to 1
    const threshold = maxVal - (t * (maxVal - minVal));
    return threshold;
}

async function toggleListening() {
    if (isListening) {
        stopListening();
    } else {
        startListening();
    }
}

async function startListening() {
    try {
        // PERMISSION CHECK: Browsers block Mic on HTTP (except localhost)
        if (window.isSecureContext === false) {
            alert(
                "⚠️ Security Restriction ⚠️\n\n" +
                "Microphone access is blocked because you are using HTTP (insecure).\n\n" +
                "To fix this on Android (Chrome):\n" +
                "1. Go to 'chrome://flags/#unsafely-treat-insecure-origin-as-secure'\n" +
                "2. Enable it and add: " + window.location.origin + "\n" +
                "3. Restart Chrome."
            );
            return; // Stop here
        }

        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
        }

        // Resume context if suspended (browser policy)
        if (audioContext.state === 'suspended') {
            await audioContext.resume();
        }

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });

        microphone = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();

        analyser.fftSize = 256;
        microphone.connect(analyser);

        isListening = true;
        updateUIState(true);
        draw();

    } catch (err) {
        console.error('Error accessing microphone:', err);
        alert('Could not access microphone. Please ensure you have granted permission and are accessing via HTTPS or Localhost.');
        updateUIState(false);
    }
}

function stopListening() {
    isListening = false;
    updateUIState(false);

    if (microphone) {
        microphone.disconnect();
        microphone = null;
    }

    cancelAnimationFrame(animationId);

    // Clear canvas
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
}

function updateUIState(active) {
    if (active) {
        toggleBtn.classList.add('listening');
        toggleBtn.innerHTML = '<span class="icon">⏹️</span> Stop Listening';
        statusIndicator.classList.add('active');
        statusIndicator.innerText = 'Listening...';
    } else {
        toggleBtn.classList.remove('listening');
        toggleBtn.innerHTML = '<span class="icon">🎙️</span> Start Listening';
        statusIndicator.classList.remove('active');
        statusIndicator.innerText = 'Offline';
    }
}

function resetCount() {
    clickCount = 0;
    saveAndDisplay();
}

function saveAndDisplay() {
    localStorage.setItem('switch_count', clickCount);
    updateDisplay(true);
}

function updateDisplay(animate) {
    countValueDisplay.innerText = clickCount;
    if (animate) {
        countValueDisplay.classList.add('bump');
        setTimeout(() => countValueDisplay.classList.remove('bump'), 100);
    }
}

// Main Loop
function draw() {
    if (!isListening) return;

    animationId = requestAnimationFrame(draw);

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteTimeDomainData(dataArray);

    // 1. Visualize (Waveform)
    canvasCtx.fillStyle = '#1e293b'; // slightly clear to leave trails? No, strict clear
    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);

    canvasCtx.lineWidth = 2;
    canvasCtx.strokeStyle = '#38bdf8';
    canvasCtx.beginPath();

    let sliceWidth = canvas.width * 1.0 / bufferLength;
    let x = 0;

    // 2. Analyze Volume (RMS) for detection
    let sumSquares = 0;

    for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0; // normalize 0-255 to 0-2 (1 is center)
        const y = v * canvas.height / 2;

        if (i === 0) {
            canvasCtx.moveTo(x, y);
        } else {
            canvasCtx.lineTo(x, y);
        }

        x += sliceWidth;

        // Calculate power (deviation from 128 center)
        const normalized = (dataArray[i] - 128) / 128;
        sumSquares += normalized * normalized;
    }

    canvasCtx.stroke();

    // RMS Calculation
    const rms = Math.sqrt(sumSquares / bufferLength);

    // Check Threshold
    const threshold = getThreshold();
    const now = Date.now();

    // Debug helper (uncomment to calibrate)
    // console.log(`RMS: ${rms.toFixed(4)} | Threshold: ${threshold.toFixed(4)}`);

    if (rms > threshold && (now - lastClickTime > DEBOUNCE_TIME)) {
        // Detected!
        clickCount++;
        lastClickTime = now;
        saveAndDisplay();

        // Visual flare
        canvasCtx.fillStyle = 'rgba(74, 222, 128, 0.2)';
        canvasCtx.fillRect(0, 0, canvas.width, canvas.height);
    }
}

// Start
init();
