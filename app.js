/* ==========================================
   BiteBalance - Application Controller (JS)
   Features: LocalStorage Sync, UI Updates, AI Scanner Sim, Canvas Chart
   ========================================== */

// --- 1. Food Database (Editable & Persisted in LocalStorage) ---
const DEFAULT_FOOD_DATABASE = [
    { id: "db-1", name: "地瓜", kcal: 124, weight: 100, carb: 28.5, protein: 1.5, fat: 0.2, category: "澱粉類" },
    { id: "db-2", name: "茶葉蛋", kcal: 75, weight: 50, carb: 1.0, protein: 7.0, fat: 5.0, category: "蛋白質" },
    { id: "db-3", name: "即食雞胸肉", kcal: 135, weight: 110, carb: 1.5, protein: 24.0, fat: 2.0, category: "蛋白質" },
    { id: "db-4", name: "香蕉", kcal: 90, weight: 100, carb: 23.0, protein: 1.1, fat: 0.3, category: "水果類" },
    { id: "db-5", name: "低脂鮮乳", kcal: 120, weight: 240, carb: 12.0, protein: 8.0, fat: 4.0, category: "乳品類" },
    { id: "db-6", name: "滷排骨便當", kcal: 750, weight: 450, carb: 95.0, protein: 28.0, fat: 26.0, category: "複合餐點" },
    { id: "db-7", name: "無糖綠茶", kcal: 0, weight: 500, carb: 0.0, protein: 0.0, fat: 0.0, category: "飲料類" },
    { id: "db-8", name: "綜合堅果", kcal: 160, weight: 25, carb: 6.0, protein: 5.0, fat: 14.0, category: "油脂類" },
    { id: "db-9", name: "煎鮭魚排", kcal: 280, weight: 150, carb: 0.0, protein: 30.0, fat: 16.0, category: "蛋白質" },
    { id: "db-10", name: "燕麥片", kcal: 145, weight: 40, carb: 26.0, protein: 5.0, fat: 2.5, category: "澱粉類" }
];

let foodDatabase = [];
let editingDbFoodId = null;

// Default target goals (updated dynamically from userProfile)
const TARGETS = {
    calories: 2000,
    carb: 250,      // grams
    protein: 100,   // grams
    fat: 65         // grams
};

const DEFAULT_PROFILE = {
    gender: "male",
    age: 30,
    height: 170,
    weight: 65,
    activity: 1.375
};

let userProfile = { ...DEFAULT_PROFILE };
let selectedDateObj = new Date();
selectedDateObj.setHours(0, 0, 0, 0);

let reminderSettings = {
    burnGoal: 2000,
    intervalMinutes: 0
};
let reminderTimerId = null;
let syncId = "";
let isPullingFromCloud = false;

// Global App State
let appState = {
    currentDate: "",
    meals: {
        breakfast: [],
        lunch: [],
        dinner: [],
        snack: []
    },
    burns: [],
    water: 0, // in ml
    activeQuickAddCategory: "breakfast" // tracks which meal quick add button was clicked
};

// AI Scanner State
let scanSource = "camera";
let uploadedFileName = "";
let currentScannedResult = null;

// SVG Circle properties
const CIRCLE_CIRCUMFERENCE = 464.96; // 2 * PI * 74

// --- 2. Initialize App ---
document.addEventListener("DOMContentLoaded", async () => {
    loadSyncId();
    loadProfileFromStorage();
    loadFoodDatabase();
    loadReminderSettings();
    initDate();
    loadStateFromStorage();
    const didUrlBurnSync = checkUrlBurnSync();
    setupEventListeners();
    renderWaterCups();
    updateExercisePreview();
    updateUI();
    startReminderTimer();
    drawTrendChart();
    registerServiceWorker();
    if (syncId) {
        if (didUrlBurnSync) {
            await pushToCloud("day_log", appState, appState.currentDate);
        }
        pullFromCloud(false);
    }

    // Auto-check date rollover and pull latest cloud data when returning to the app/tab
    let lastAutoSyncAt = 0;
    const handleAppResume = () => {
        if (document.visibilityState && document.visibilityState !== "visible") return;
        const todayKey = formatDateKey(new Date());
        const now = Date.now();
        if (appState.currentDate !== todayKey) {
            // If user left the tab open overnight, roll forward to today if they were on yesterday
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            if (appState.currentDate === formatDateKey(yesterday)) {
                initDate();
                loadStateFromStorage();
                updateUI();
            }
        }
        if (syncId && now - lastAutoSyncAt > 15000) {
            lastAutoSyncAt = now;
            pullFromCloud(false);
        }
    };
    document.addEventListener("visibilitychange", handleAppResume);
    window.addEventListener("focus", handleAppResume);
});

function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("./sw.js").catch(() => {
            // Ignore SW registration errors on unsupported local file:// origins
        });
    }
}

function formatDateKey(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function formatDisplayDate(dateObj) {
    const daysOfWeek = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((dateObj - today) / (1000 * 60 * 60 * 24));
    const m = dateObj.getMonth() + 1;
    const d = dateObj.getDate();
    const w = daysOfWeek[dateObj.getDay()];

    if (diffDays === 0) return `今天, ${m}月${d}日 (${w})`;
    if (diffDays === -1) return `昨天, ${m}月${d}日 (${w})`;
    if (diffDays === 1) return `明天, ${m}月${d}日 (${w})`;
    return `${m}月${d}日 (${w})`;
}

function initDate() {
    selectedDateObj = new Date();
    selectedDateObj.setHours(0, 0, 0, 0);
    appState.currentDate = formatDateKey(selectedDateObj);
    document.getElementById("display-date").textContent = formatDisplayDate(selectedDateObj);
}

// Setup Event Listeners
function setupEventListeners() {
    // Theme Toggle
    const themeBtn = document.getElementById("theme-btn");
    themeBtn.addEventListener("click", () => {
        document.body.classList.toggle("dark-mode");
        const icon = themeBtn.querySelector("i");
        if (document.body.classList.contains("dark-mode")) {
            icon.className = "fa-solid fa-sun";
        } else {
            icon.className = "fa-solid fa-moon";
        }
        // Redraw trend chart with updated theme colors
        setTimeout(drawTrendChart, 100);
    });

    // Date Switchers
    document.getElementById("prev-day").addEventListener("click", () => {
        switchDate(-1);
    });
    document.getElementById("next-day").addEventListener("click", () => {
        switchDate(1);
    });

    // Cloud Sync Modal Controls
    const syncModal = document.getElementById("sync-modal");
    const syncIdInput = document.getElementById("sync-id-input");

    const refreshSyncModalUi = () => {
        syncIdInput.value = syncId;
        const origin = window.location.origin === "null" ? "https://你的網域" : window.location.origin;
        const displayId = syncId || "你的同步代碼";
        document.getElementById("sync-shortcut-api-url").textContent = `${origin}/api/sync?syncId=${displayId}&burned=總和`;
        document.getElementById("sync-modal-status").textContent = syncId
            ? `目前已啟用同步代碼：${syncId}`
            : "尚未設定同步代碼（目前僅儲存於本機）";
    };

    document.getElementById("btn-open-sync").addEventListener("click", () => {
        refreshSyncModalUi();
        syncModal.classList.remove("hidden");
    });
    document.getElementById("btn-close-sync").addEventListener("click", () => {
        syncModal.classList.add("hidden");
    });

    syncIdInput.addEventListener("input", () => {
        const previewId = sanitizeSyncIdClient(syncIdInput.value) || "你的同步代碼";
        const origin = window.location.origin === "null" ? "https://你的網域" : window.location.origin;
        document.getElementById("sync-shortcut-api-url").textContent = `${origin}/api/sync?syncId=${previewId}&burned=總和`;
    });

    document.getElementById("btn-save-sync-pull").addEventListener("click", async () => {
        const cleaned = sanitizeSyncIdClient(syncIdInput.value);
        if (!cleaned) {
            triggerToast("請輸入有效的同步代碼（英數字、-、_）");
            return;
        }
        syncId = cleaned;
        localStorage.setItem("bitebalance_sync_id", syncId);
        refreshSyncModalUi();
        await pullFromCloud(true);
    });

    document.getElementById("btn-push-local-cloud").addEventListener("click", async () => {
        const cleaned = sanitizeSyncIdClient(syncIdInput.value);
        if (!cleaned) {
            triggerToast("請先輸入同步代碼");
            return;
        }
        syncId = cleaned;
        localStorage.setItem("bitebalance_sync_id", syncId);
        refreshSyncModalUi();
        await pushFullLocalToCloud();
    });

    document.getElementById("btn-disable-sync").addEventListener("click", () => {
        syncId = "";
        localStorage.removeItem("bitebalance_sync_id");
        updateSyncHeaderLabel("idle");
        refreshSyncModalUi();
        triggerToast("已停用雲端同步，改為僅存本機");
    });

    // Profile / BMR Modal Controls
    const profileModal = document.getElementById("profile-modal");
    const openProfileModal = () => {
        document.getElementById("profile-gender").value = userProfile.gender;
        document.getElementById("profile-age").value = userProfile.age;
        document.getElementById("profile-weight").value = userProfile.weight;
        document.getElementById("profile-height").value = userProfile.height;
        document.getElementById("profile-activity").value = String(userProfile.activity);
        updateProfilePreview();
        profileModal.classList.remove("hidden");
    };
    const closeProfileModal = () => profileModal.classList.add("hidden");

    document.getElementById("btn-open-profile").addEventListener("click", openProfileModal);
    document.getElementById("btn-edit-bmr-inline").addEventListener("click", openProfileModal);
    document.getElementById("btn-refresh-cloud").addEventListener("click", async () => {
        if (!syncId) {
            triggerToast("請先點擊上方「雲端同步」設定同步代碼");
            return;
        }
        await pullFromCloud(true);
    });
    document.getElementById("btn-close-profile").addEventListener("click", closeProfileModal);
    document.getElementById("btn-cancel-profile").addEventListener("click", closeProfileModal);

    ["profile-gender", "profile-age", "profile-weight", "profile-height", "profile-activity"].forEach(id => {
        document.getElementById(id).addEventListener("input", updateProfilePreview);
    });

    document.getElementById("profile-form").addEventListener("submit", (e) => {
        e.preventDefault();
        userProfile = {
            gender: document.getElementById("profile-gender").value,
            age: parseInt(document.getElementById("profile-age").value, 10) || 30,
            weight: parseFloat(document.getElementById("profile-weight").value) || 65,
            height: parseFloat(document.getElementById("profile-height").value) || 170,
            activity: parseFloat(document.getElementById("profile-activity").value) || 1.375
        };
        saveProfileToStorage();
        updateExercisePreview();
        updateUI();
        closeProfileModal();
        triggerToast("已更新身體數值與每日消耗目標");
    });

    // iPhone Guide Modal Controls
    const iphoneGuideModal = document.getElementById("iphone-guide-modal");
    document.getElementById("btn-open-iphone-guide").addEventListener("click", () => {
        const baseUrl = window.location.origin === "null" ? "https://你的網域" : `${window.location.origin}${window.location.pathname}`;
        document.getElementById("shortcut-url-example").textContent = `${baseUrl}?burned=活動能量總和`;
        iphoneGuideModal.classList.remove("hidden");
    });
    document.getElementById("btn-close-iphone-guide").addEventListener("click", () => {
        iphoneGuideModal.classList.add("hidden");
    });

    // Burn Goal & Interval Reminder Controls
    const burnGoalInput = document.getElementById("burn-goal-input");
    const reminderSelect = document.getElementById("reminder-interval");
    burnGoalInput.value = reminderSettings.burnGoal;
    reminderSelect.value = String(reminderSettings.intervalMinutes);

    burnGoalInput.addEventListener("input", () => {
        const val = parseInt(burnGoalInput.value, 10);
        if (val > 0) {
            reminderSettings.burnGoal = val;
            saveReminderSettings();
            updateUI();
        }
    });

    reminderSelect.addEventListener("change", async () => {
        const mins = parseInt(reminderSelect.value, 10) || 0;
        if (mins > 0) {
            const granted = await requestNotificationPermission();
            if (!granted) {
                reminderSelect.value = "0";
                reminderSettings.intervalMinutes = 0;
                saveReminderSettings();
                return;
            }
            triggerToast(`已開啟每 ${mins} 分鐘燃脂提醒（App 開啟時生效）`);
        } else {
            triggerToast("已關閉定時提醒");
        }
        reminderSettings.intervalMinutes = mins;
        saveReminderSettings();
        startReminderTimer();
    });

    document.getElementById("btn-test-reminder").addEventListener("click", async () => {
        const granted = await requestNotificationPermission();
        if (granted) {
            sendBurnReminderNotification();
        }
    });

    // Exercise Burn Calculator Controls
    const exerciseTypeSelect = document.getElementById("exercise-type");
    const exerciseDurationInput = document.getElementById("exercise-duration");
    const exerciseCustomKcalInput = document.getElementById("exercise-custom-kcal");

    exerciseTypeSelect.addEventListener("change", () => {
        const isCustom = exerciseTypeSelect.value === "custom";
        document.getElementById("exercise-duration-group").classList.toggle("hidden", isCustom);
        document.getElementById("exercise-custom-kcal-group").classList.toggle("hidden", !isCustom);
        updateExercisePreview();
    });
    exerciseDurationInput.addEventListener("input", updateExercisePreview);
    exerciseCustomKcalInput.addEventListener("input", updateExercisePreview);

    document.getElementById("exercise-log-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const typeVal = exerciseTypeSelect.value;
        const selectedText = exerciseTypeSelect.options[exerciseTypeSelect.selectedIndex].text.split(" (")[0];
        let kcal = 0;
        let duration = 0;

        if (typeVal === "custom") {
            kcal = parseInt(exerciseCustomKcalInput.value, 10) || 0;
            if (kcal <= 0) {
                triggerToast("請輸入有效的消耗熱量");
                return;
            }
            addBurnItem({ name: "自訂 / Apple 健康消耗", kcal, duration: 0 });
            exerciseCustomKcalInput.value = "";
        } else {
            const met = parseFloat(typeVal);
            duration = parseInt(exerciseDurationInput.value, 10) || 0;
            if (duration <= 0) {
                triggerToast("請輸入有效的運動時間");
                return;
            }
            kcal = Math.round(met * userProfile.weight * (duration / 60));
            addBurnItem({ name: selectedText, kcal, duration });
        }
        updateExercisePreview();
    });

    // Modal Control
    const modal = document.getElementById("manual-log-modal");
    const openBtn = document.getElementById("btn-open-manual-log");
    const closeBtn = document.getElementById("btn-close-modal");
    const cancelCustomBtn = document.getElementById("btn-cancel-custom");

    const openModal = () => {
        modal.classList.remove("hidden");
        // Clear forms
        document.getElementById("custom-food-form").reset();
        document.getElementById("food-search-input").value = "";
        filterQuickFoods("");
    };

    const closeModal = () => {
        modal.classList.add("hidden");
    };

    openBtn.addEventListener("click", () => {
        appState.activeQuickAddCategory = "lunch"; // Default
        document.getElementById("modal-title-text").innerHTML = `<i class="fa-solid fa-circle-plus text-primary"></i> 記錄午餐食物`;
        openModal();
    });
    closeBtn.addEventListener("click", closeModal);
    cancelCustomBtn.addEventListener("click", closeModal);
    
    // Modal Tab Switching
    const tabQuick = document.getElementById("tab-quick");
    const tabCustom = document.getElementById("tab-custom");
    const paneQuick = document.getElementById("pane-quick");
    const paneCustom = document.getElementById("pane-custom");

    tabQuick.addEventListener("click", () => {
        tabQuick.classList.add("active");
        tabCustom.classList.remove("active");
        paneQuick.classList.add("active-pane");
        paneCustom.classList.remove("active-pane");
    });

    tabCustom.addEventListener("click", () => {
        tabCustom.classList.add("active");
        tabQuick.classList.remove("active");
        paneCustom.classList.add("active-pane");
        paneQuick.classList.remove("active-pane");
    });

    // Food Quick Search Filter & Editable Food DB
    const searchInput = document.getElementById("food-search-input");
    searchInput.addEventListener("input", (e) => {
        filterQuickFoods(e.target.value);
    });

    const dbEditorForm = document.getElementById("food-db-editor-form");
    document.getElementById("btn-new-db-food").addEventListener("click", () => {
        openFoodDbEditor(null);
    });
    document.getElementById("btn-cancel-db-edit").addEventListener("click", () => {
        dbEditorForm.classList.add("hidden");
        editingDbFoodId = null;
    });
    dbEditorForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const itemData = {
            name: document.getElementById("db-food-name").value.trim(),
            category: document.getElementById("db-food-category").value,
            kcal: parseInt(document.getElementById("db-food-kcal").value, 10) || 0,
            weight: parseInt(document.getElementById("db-food-weight").value, 10) || 100,
            carb: parseFloat(document.getElementById("db-food-carb").value) || 0,
            protein: parseFloat(document.getElementById("db-food-protein").value) || 0,
            fat: parseFloat(document.getElementById("db-food-fat").value) || 0
        };
        if (!itemData.name) return;

        if (editingDbFoodId) {
            const idx = foodDatabase.findIndex(f => f.id === editingDbFoodId);
            if (idx >= 0) {
                foodDatabase[idx] = { ...foodDatabase[idx], ...itemData };
                triggerToast(`已更新食物庫：${itemData.name}`);
            }
        } else {
            foodDatabase.unshift({
                id: "db-" + Date.now() + Math.random().toString(36).substr(2, 4),
                ...itemData
            });
            triggerToast(`已新增到食物庫：${itemData.name}`);
        }
        saveFoodDatabase();
        dbEditorForm.classList.add("hidden");
        editingDbFoodId = null;
        filterQuickFoods(searchInput.value);
    });

    // Custom Food Form Submission
    document.getElementById("custom-food-form").addEventListener("submit", (e) => {
        e.preventDefault();
        
        const name = document.getElementById("food-name-input").value.trim();
        const kcal = parseInt(document.getElementById("food-kcal-input").value, 10) || 0;
        const weight = parseInt(document.getElementById("food-weight-input").value, 10) || 100;
        const category = document.getElementById("meal-type-select").value;
        
        const carb = parseFloat(document.getElementById("food-carb-input").value) || 0;
        const protein = parseFloat(document.getElementById("food-protein-input").value) || 0;
        const fat = parseFloat(document.getElementById("food-fat-input").value) || 0;

        addFoodItem(category, { name, kcal, weight, carb, protein, fat });

        if (document.getElementById("save-custom-to-db").checked && name) {
            foodDatabase.unshift({
                id: "db-" + Date.now() + Math.random().toString(36).substr(2, 4),
                name,
                kcal,
                weight,
                carb,
                protein,
                fat,
                category: "自訂"
            });
            saveFoodDatabase();
        }
        closeModal();
    });

    // AI Scanner simulation click
    const btnStartScan = document.getElementById("btn-start-scan");
    const btnUploadTrigger = document.getElementById("btn-upload-trigger");
    const imageUpload = document.getElementById("image-upload");
    const scanImg = document.getElementById("scan-img");
    const viewport = document.getElementById("camera-viewport");
    const scanStatus = document.getElementById("scan-status-lbl");
    const analysisResults = document.getElementById("analysis-results");

    const adjustWeightInput = document.getElementById("adjust-weight");
    const adjustKcalInput = document.getElementById("adjust-kcal");

    // Real-time Portion/Calorie manual adjustments sync
    adjustWeightInput.addEventListener("input", (e) => {
        const newWeight = parseInt(e.target.value) || 0;
        if (currentScannedResult) {
            currentScannedResult.weight = newWeight;
            document.querySelector(".detected-food-card .food-weight").textContent = `估計重量: ~${newWeight}g`;
        }
    });

    adjustKcalInput.addEventListener("input", (e) => {
        const newKcal = parseInt(e.target.value) || 0;
        if (currentScannedResult) {
            const oldKcal = currentScannedResult.kcal || 1;
            const ratio = newKcal / oldKcal;
            currentScannedResult.kcal = newKcal;
            currentScannedResult.carb = parseFloat((currentScannedResult.carb * ratio).toFixed(1));
            currentScannedResult.protein = parseFloat((currentScannedResult.protein * ratio).toFixed(1));
            currentScannedResult.fat = parseFloat((currentScannedResult.fat * ratio).toFixed(1));

            // Update result cards
            document.querySelector(".detected-food-card .kcal-display").textContent = `${newKcal} kcal`;
            document.querySelector(".detected-food-card .food-macros-chips").innerHTML = `
                <span class="chip font-carb">碳水 ${currentScannedResult.carb}g</span>
                <span class="chip font-protein">蛋白 ${currentScannedResult.protein}g</span>
                <span class="chip font-fat">脂肪 ${currentScannedResult.fat}g</span>
            `;
        }
    });

    // Trigger hidden file upload
    btnUploadTrigger.addEventListener("click", () => {
        if (viewport.classList.contains("scanning")) return;
        imageUpload.click();
    });

    // Handle file upload and start scanning
    imageUpload.addEventListener("change", (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            scanImg.src = event.target.result;
            scanSource = "upload";
            uploadedFileName = file.name;
            startAIScan();
        };
        reader.readAsDataURL(file);
    });

    btnStartScan.addEventListener("click", () => {
        // Prevent clicking while scanning
        if (viewport.classList.contains("scanning")) return;

        // Restore default mock image
        scanImg.src = "healthy_meal.png";
        scanSource = "camera";
        uploadedFileName = "";
        startAIScan();
    });

    function startAIScan() {
        // Reset scanning visual state
        analysisResults.classList.add("hidden");
        viewport.classList.remove("scanned");
        viewport.classList.add("scanning");
        scanStatus.textContent = "🔍 對焦並識別食物餐盤中...";

        // Analyze and generate dynamic results
        currentScannedResult = generateScanResult(scanSource, uploadedFileName);

        // Update target visual text results in the AI box
        const foodNameNode = document.querySelector(".detected-food-card .food-name");
        const foodWeightNode = document.querySelector(".detected-food-card .food-weight");
        const kcalDisplayNode = document.querySelector(".detected-food-card .kcal-display");
        const compNode = document.querySelector(".detected-food-card .composition-details");
        const chipsContainer = document.querySelector(".detected-food-card .food-macros-chips");

        foodNameNode.textContent = currentScannedResult.name;
        foodWeightNode.textContent = `估計重量: ~${currentScannedResult.weight}g`;
        kcalDisplayNode.textContent = `${currentScannedResult.kcal} kcal`;
        
        chipsContainer.innerHTML = `
            <span class="chip font-carb">碳水 ${currentScannedResult.carb}g</span>
            <span class="chip font-protein">蛋白 ${currentScannedResult.protein}g</span>
            <span class="chip font-fat">脂肪 ${currentScannedResult.fat}g</span>
        `;
        
        compNode.innerHTML = currentScannedResult.composition.map(item => `<span class="comp-item">${item}</span>`).join("");

        // Populate manual adjust controls
        adjustWeightInput.value = currentScannedResult.weight;
        adjustKcalInput.value = currentScannedResult.kcal;

        // Step-wise simulated AI log
        setTimeout(() => {
            scanStatus.textContent = "⚡ 分析食物成分與估算密度...";
        }, 800);

        setTimeout(() => {
            scanStatus.textContent = `⚖️ 估算餐點總重量中 (${currentScannedResult.weight}g)...`;
        }, 1500);

        setTimeout(() => {
            viewport.classList.remove("scanning");
            viewport.classList.add("scanned");
            scanStatus.textContent = "✅ 分析完成！";
            analysisResults.classList.remove("hidden");
            
            // Scroll to analysis results
            analysisResults.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 2200);
    }

    // Confirm scan add log
    document.getElementById("btn-confirm-scan-log").addEventListener("click", () => {
        if (!currentScannedResult) return;
        const mealType = document.getElementById("scan-meal-type").value;
        
        const scanMeal = {
            name: `${currentScannedResult.name} (${scanSource === "camera" ? "AI 拍照" : "AI 上傳"})`,
            kcal: currentScannedResult.kcal,
            weight: currentScannedResult.weight,
            carb: currentScannedResult.carb,
            protein: currentScannedResult.protein,
            fat: currentScannedResult.fat
        };

        addFoodItem(mealType, scanMeal);

        // Hide results again
        analysisResults.classList.add("hidden");
        viewport.classList.remove("scanned");
        scanStatus.textContent = "準備掃描餐點...";
    });
}

// --- 3. Profile, BMR/TDEE & Storage Logic ---
function calculateBMR(profile) {
    const base = 10 * profile.weight + 6.25 * profile.height - 5 * profile.age;
    return profile.gender === "female" ? base - 161 : base + 5;
}

function calculateTDEE(profile) {
    return Math.round(calculateBMR(profile) * profile.activity);
}

function calculateTargetCalories(profile) {
    return Math.round(profile.weight * 35);
}

function calculateWaterGoal(profile) {
    const min = Math.round(profile.weight * 30);
    const max = Math.round(profile.weight * 35);
    const factorMap = {
        "1.2": 30,
        "1.375": 32,
        "1.55": 34,
        "1.725": 35
    };
    const factor = factorMap[String(profile.activity)] || 33;
    const target = Math.round(profile.weight * factor);
    const cups = Math.max(6, Math.min(16, Math.ceil(target / 250)));
    return { min, max, target, cups };
}

function loadProfileFromStorage() {
    const stored = localStorage.getItem("bitebalance_profile");
    if (stored) {
        try {
            userProfile = { ...DEFAULT_PROFILE, ...JSON.parse(stored) };
        } catch (e) {
            userProfile = { ...DEFAULT_PROFILE };
        }
    }
    TARGETS.calories = calculateTargetCalories(userProfile);
}

function saveProfileToStorage() {
    localStorage.setItem("bitebalance_profile", JSON.stringify(userProfile));
    TARGETS.calories = calculateTargetCalories(userProfile);
    if (!isPullingFromCloud) {
        pushToCloud("profile", userProfile);
    }
}

function loadReminderSettings() {
    const stored = localStorage.getItem("bitebalance_reminder");
    if (stored) {
        try {
            reminderSettings = { ...reminderSettings, ...JSON.parse(stored) };
        } catch (e) {
            // keep defaults
        }
    }
}

function saveReminderSettings() {
    localStorage.setItem("bitebalance_reminder", JSON.stringify(reminderSettings));
    if (!isPullingFromCloud) {
        pushToCloud("reminder", reminderSettings);
    }
}

async function requestNotificationPermission() {
    if (!("Notification" in window)) {
        triggerToast("此瀏覽器不支援系統通知");
        return false;
    }
    if (Notification.permission === "granted") return true;
    if (Notification.permission === "denied") {
        triggerToast("通知權限已被封鎖，請到瀏覽器設定開啟");
        return false;
    }
    const result = await Notification.requestPermission();
    if (result !== "granted") {
        triggerToast("未允許通知權限");
        return false;
    }
    return true;
}

function startReminderTimer() {
    if (reminderTimerId) {
        clearInterval(reminderTimerId);
        reminderTimerId = null;
    }
    if (reminderSettings.intervalMinutes > 0) {
        reminderTimerId = setInterval(() => {
            sendBurnReminderNotification();
        }, reminderSettings.intervalMinutes * 60 * 1000);
    }
}

function getBurnSummary() {
    const bmr = Math.round(calculateBMR(userProfile));
    const activeBurn = (appState.burns || []).reduce((sum, item) => sum + (item.kcal || 0), 0);
    const totalBurned = bmr + activeBurn;
    const goal = reminderSettings.burnGoal || 2000;
    const remaining = Math.max(0, goal - totalBurned);
    return { bmr, activeBurn, totalBurned, goal, remaining };
}

async function sendBurnReminderNotification() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const { bmr, activeBurn, totalBurned, goal, remaining } = getBurnSummary();
    const title = "BiteBalance 每日消耗提醒";
    const body = remaining > 0
        ? `目標 ${goal} kcal，已消耗 ${totalBurned} kcal（BMR ${bmr} + 運動 ${activeBurn}），還剩 ${remaining} kcal 要努力！`
        : `恭喜！已達成今日 ${goal} kcal 消耗目標（總消耗 ${totalBurned} kcal）！`;

    try {
        if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.ready;
            if (reg && reg.showNotification) {
                await reg.showNotification(title, {
                    body,
                    icon: "icon-192.png",
                    tag: "bitebalance-burn-reminder"
                });
                return;
            }
        }
        new Notification(title, { body, icon: "icon-192.png" });
    } catch (e) {
        triggerToast(body);
    }
}

function updateProfilePreview() {
    const tempProfile = {
        gender: document.getElementById("profile-gender").value,
        age: parseInt(document.getElementById("profile-age").value, 10) || 30,
        weight: parseFloat(document.getElementById("profile-weight").value) || 65,
        height: parseFloat(document.getElementById("profile-height").value) || 170,
        activity: parseFloat(document.getElementById("profile-activity").value) || 1.375
    };
    document.getElementById("preview-bmr").textContent = `${Math.round(calculateBMR(tempProfile))} kcal`;
    document.getElementById("preview-tdee").textContent = `${calculateTargetCalories(tempProfile)} kcal`;
    const waterGoal = calculateWaterGoal(tempProfile);
    document.getElementById("preview-water").textContent = `${waterGoal.min}–${waterGoal.max} ml`;
}

function updateExercisePreview() {
    const typeVal = document.getElementById("exercise-type").value;
    const lbl = document.getElementById("exercise-preview-lbl");
    if (typeVal === "custom") {
        const customKcal = parseInt(document.getElementById("exercise-custom-kcal").value, 10) || 0;
        lbl.textContent = `輸入消耗: ${customKcal} kcal`;
    } else {
        const met = parseFloat(typeVal);
        const mins = parseInt(document.getElementById("exercise-duration").value, 10) || 0;
        const est = Math.round(met * userProfile.weight * (mins / 60));
        lbl.textContent = `預估消耗: ${est} kcal`;
    }
}

function checkUrlBurnSync() {
    const params = new URLSearchParams(window.location.search);
    const burnedParam = params.get("burned");
    if (!burnedParam) return false;
    const cleaned = burnedParam.replace(/,/g, "");
    const match = cleaned.match(/[\d.]+/);
    const burnedVal = match ? Math.round(parseFloat(match[0])) : NaN;
    if (Number.isFinite(burnedVal) && burnedVal >= 0) {
        if (!Array.isArray(appState.burns)) appState.burns = [];
        // Remove initial sample burn if present so synced Apple Health value matches directly
        appState.burns = appState.burns.filter(b => b.id !== "mock-burn-1");
        const existingIdx = appState.burns.findIndex(b => b.id === "apple-health-sync");
        const syncEntry = {
            id: "apple-health-sync",
            name: "Apple 健康活動同步",
            kcal: burnedVal,
            duration: 0
        };
        if (existingIdx >= 0) {
            appState.burns[existingIdx] = syncEntry;
        } else {
            appState.burns.unshift(syncEntry);
        }
        const storageKey = `bitebalance_log_${appState.currentDate}`;
        localStorage.setItem(storageKey, JSON.stringify(appState));
        setTimeout(() => triggerToast(`已同步 Apple 健康消耗：${burnedVal} kcal`), 300);
        if (window.history && window.history.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        return true;
    }
    return false;
}

function switchDate(direction) {
    selectedDateObj.setDate(selectedDateObj.getDate() + direction);
    appState.currentDate = formatDateKey(selectedDateObj);
    document.getElementById("display-date").textContent = formatDisplayDate(selectedDateObj);

    loadStateFromStorage();
    updateUI();
    if (syncId) {
        pullFromCloud(false);
    }
}

function loadStateFromStorage() {
    const storageKey = `bitebalance_log_${appState.currentDate}`;
    const stored = localStorage.getItem(storageKey);
    
    if (stored) {
        try {
            appState = JSON.parse(stored);
            if (!Array.isArray(appState.burns)) {
                appState.burns = [];
            }
            // Ensure all loaded meal items have a unique id for deletion to work
            let migrated = false;
            const categories = ["breakfast", "lunch", "dinner", "snack"];
            categories.forEach(cat => {
                if (appState.meals && appState.meals[cat]) {
                    appState.meals[cat].forEach(item => {
                        if (!item.id) {
                            item.id = "mock-" + Math.random().toString(36).substr(2, 9);
                            migrated = true;
                        }
                    });
                }
            });
            if (migrated) {
                saveStateToStorage();
            }
        } catch (e) {
            console.error("Error parsing localstorage health state", e);
            resetStateForDate();
        }
    } else {
        resetStateForDate();
    }
}

function saveStateToStorage() {
    const storageKey = `bitebalance_log_${appState.currentDate}`;
    localStorage.setItem(storageKey, JSON.stringify(appState));
    if (!isPullingFromCloud) {
        pushToCloud("day_log", appState, appState.currentDate);
    }
}

function resetStateForDate() {
    appState.meals = {
        breakfast: [],
        lunch: [],
        dinner: [],
        snack: []
    };
    appState.burns = [];
    appState.water = 0;

    // Load mock sample data for today on first visit to showcase a vibrant dashboard immediately
    const todayKey = formatDateKey(new Date());
    if (appState.currentDate === todayKey) {
        appState.meals.breakfast = [
            { id: "mock-1", name: "地瓜", kcal: 124, weight: 100, carb: 28.5, protein: 1.5, fat: 0.2 },
            { id: "mock-2", name: "茶葉蛋", kcal: 75, weight: 50, carb: 1.0, protein: 7.0, fat: 5.0 },
            { id: "mock-3", name: "低脂鮮乳", kcal: 120, weight: 240, carb: 12.0, protein: 8.0, fat: 4.0 }
        ];
        appState.burns = [];
        appState.water = 1000; // 4 cups filled
    }
}

// --- 4. Food & Burn Log Mutation Actions ---
function addBurnItem(burnItem) {
    if (!Array.isArray(appState.burns)) {
        appState.burns = [];
    }
    appState.burns.push({
        id: "burn-" + Date.now() + Math.random().toString(36).substr(2, 5),
        name: burnItem.name,
        kcal: parseInt(burnItem.kcal, 10) || 0,
        duration: parseInt(burnItem.duration, 10) || 0
    });
    saveStateToStorage();
    updateUI();
    triggerToast(`已記錄消耗：${burnItem.name} (-${burnItem.kcal} kcal)`);
}

function deleteBurnItem(burnId) {
    appState.burns = (appState.burns || []).filter(item => item.id !== burnId);
    saveStateToStorage();
    updateUI();
    triggerToast("已移除消耗紀錄");
}
function addFoodItem(mealCategory, foodItem) {
    if (!appState.meals[mealCategory]) {
        appState.meals[mealCategory] = [];
    }
    
    appState.meals[mealCategory].push({
        id: Date.now() + Math.random().toString(36).substr(2, 5),
        name: foodItem.name,
        kcal: parseInt(foodItem.kcal),
        weight: parseInt(foodItem.weight) || 100,
        carb: parseFloat(foodItem.carb) || 0,
        protein: parseFloat(foodItem.protein) || 0,
        fat: parseFloat(foodItem.fat) || 0
    });
    
    saveStateToStorage();
    updateUI();
    triggerToast(`已成功記錄：${foodItem.name}`);
}

function deleteFoodItem(mealCategory, itemId) {
    console.log("deleteFoodItem called:", mealCategory, itemId);
    console.log("Current meals:", JSON.stringify(appState.meals[mealCategory]));
    appState.meals[mealCategory] = appState.meals[mealCategory].filter(item => item.id !== itemId);
    console.log("After filtering:", JSON.stringify(appState.meals[mealCategory]));
    saveStateToStorage();
    updateUI();
    triggerToast("已移除記錄");
}

// Add via timeline cards quick add button
function openQuickAdd(category) {
    appState.activeQuickAddCategory = category;
    
    // Capitalize / Translate category name for Modal title
    const mapping = {
        breakfast: "早餐",
        lunch: "午餐",
        dinner: "晚餐",
        snack: "點心 / 其他"
    };

    document.getElementById("modal-title-text").innerHTML = `<i class="fa-solid fa-circle-plus text-primary"></i> 記錄${mapping[category]}食物`;
    
    // Auto select target select option in custom tab
    document.getElementById("meal-type-select").value = category;

    // Show modal
    document.getElementById("manual-log-modal").classList.remove("hidden");
    document.getElementById("food-search-input").value = "";
    filterQuickFoods("");
}

// --- 5. Rendering & UI Updates ---
function updateUI() {
    // 1. Calculate sums
    let totalKcal = 0;
    let totalCarbs = 0;
    let totalProtein = 0;
    let totalFat = 0;

    const categories = ["breakfast", "lunch", "dinner", "snack"];
    
    categories.forEach(cat => {
        let catKcal = 0;
        const itemsContainer = document.getElementById(`${cat}-items`);
        const catKcalNode = document.querySelector(`#meal-${cat} .kcal-num`);
        
        if (appState.meals[cat] && appState.meals[cat].length > 0) {
            itemsContainer.innerHTML = '<div class="meal-items-list"></div>';
            const listDiv = itemsContainer.querySelector('.meal-items-list');

            appState.meals[cat].forEach(item => {
                totalKcal += item.kcal;
                catKcal += item.kcal;
                totalCarbs += item.carb;
                totalProtein += item.protein;
                totalFat += item.fat;

                // Create item node
                const itemDiv = document.createElement("div");
                itemDiv.className = "meal-item";
                itemDiv.innerHTML = `
                    <div class="item-left">
                        <span class="item-name">${item.name}</span>
                        <span class="item-portion">${item.weight}g ${item.carb > 0 ? `| 碳水 ${item.carb}g | 蛋 ${item.protein}g | 脂 ${item.fat}g` : ''}</span>
                    </div>
                    <div class="item-right">
                        <span class="item-kcal">${item.kcal} kcal</span>
                        <button class="btn-delete-item" onclick="deleteFoodItem('${cat}', '${item.id}')" title="刪除">
                            <i class="fa-regular fa-trash-can"></i>
                        </button>
                    </div>
                `;
                listDiv.appendChild(itemDiv);
            });
        } else {
            itemsContainer.innerHTML = `<div class="empty-meal-text">尚無記錄，點擊新增或使用右側 AI 辨識</div>`;
        }

        catKcalNode.textContent = catKcal;
    });

    // 2. Set Calorie Rings & Labels
    document.getElementById("consumed-calories").textContent = totalKcal;
    document.getElementById("target-calories").textContent = TARGETS.calories;
    
    const remaining = Math.max(0, TARGETS.calories - totalKcal);
    document.getElementById("remaining-calories").textContent = remaining;

    // Progress circle stroke offset
    const calorieProgressBar = document.getElementById("calorie-progress-bar");
    const percent = Math.min(100, (totalKcal / TARGETS.calories) * 100);
    const offset = CIRCLE_CIRCUMFERENCE - (percent / 100) * CIRCLE_CIRCUMFERENCE;
    calorieProgressBar.style.strokeDashoffset = offset;

    // 3. Set Macronutrients Progress Bars
    document.getElementById("carb-val").textContent = totalCarbs.toFixed(1);
    const carbPercent = Math.min(100, (totalCarbs / TARGETS.carb) * 100);
    document.getElementById("carb-progress").style.width = `${carbPercent}%`;

    document.getElementById("protein-val").textContent = totalProtein.toFixed(1);
    const proteinPercent = Math.min(100, (totalProtein / TARGETS.protein) * 100);
    document.getElementById("protein-progress").style.width = `${proteinPercent}%`;

    document.getElementById("fat-val").textContent = totalFat.toFixed(1);
    const fatPercent = Math.min(100, (totalFat / TARGETS.fat) * 100);
    document.getElementById("fat-progress").style.width = `${fatPercent}%`;

    // 4. Update Water tracker amounts
    const waterGoal = calculateWaterGoal(userProfile);
    document.getElementById("water-val").textContent = appState.water;
    document.getElementById("water-target").textContent = waterGoal.target;
    document.getElementById("water-range").textContent = `(建議 ${waterGoal.min}–${waterGoal.max} ml)`;
    const currentCupCount = document.querySelectorAll("#water-cups-container .cup-icon").length;
    if (currentCupCount !== waterGoal.cups) {
        renderWaterCups();
    }
    updateWaterCupVisuals();

    // 5. Update Daily Calorie Burn & Net Balance
    const bmr = Math.round(calculateBMR(userProfile));
    const burns = appState.burns || [];
    const activeBurn = burns.reduce((sum, item) => sum + (item.kcal || 0), 0);
    const totalBurned = bmr + activeBurn;
    const netCalories = totalKcal - totalBurned;

    document.getElementById("total-burned").textContent = totalBurned;
    document.getElementById("bmr-val").textContent = bmr;
    document.getElementById("active-burn-val").textContent = activeBurn;
    document.getElementById("daily-total-burn-val").textContent = totalBurned;

    const burnGoal = reminderSettings.burnGoal || 2000;
    const burnRemaining = Math.max(0, burnGoal - totalBurned);
    const badgeEl = document.getElementById("burn-remaining-badge");
    if (burnRemaining > 0) {
        badgeEl.className = "burn-remaining-badge";
        badgeEl.innerHTML = `還剩 <strong>${burnRemaining}</strong> kcal 要努力`;
    } else {
        badgeEl.className = "burn-remaining-badge achieved";
        badgeEl.innerHTML = `已達成目標！(超額 +${totalBurned - burnGoal} kcal)`;
    }

    const genderLabel = userProfile.gender === "female" ? "女" : "男";
    document.getElementById("profile-summary-text").textContent =
        `${genderLabel} · ${userProfile.age}歲 · ${userProfile.height}cm · ${userProfile.weight}kg（每日目標熱量 ${TARGETS.calories} kcal）`;

    const netValEl = document.getElementById("net-calories-val");
    const netStatusEl = document.getElementById("net-calories-status");
    const netSign = netCalories > 0 ? "+" : "";
    netValEl.innerHTML = `${netSign}${netCalories} <small>kcal</small>`;
    if (netCalories < 0) {
        netValEl.className = "burn-stat-value text-primary";
        netStatusEl.textContent = `熱量赤字 ${Math.abs(netCalories)} kcal（有助減脂）`;
    } else if (netCalories > 0) {
        netValEl.className = "burn-stat-value text-secondary";
        netStatusEl.textContent = `熱量盈餘 +${netCalories} kcal`;
    } else {
        netValEl.className = "burn-stat-value";
        netStatusEl.textContent = "攝取與消耗剛好平衡";
    }

    const burnListEl = document.getElementById("burn-items-list");
    if (burns.length === 0) {
        burnListEl.innerHTML = `<div class="empty-meal-text">尚無運動或額外消耗紀錄</div>`;
    } else {
        burnListEl.innerHTML = "";
        burns.forEach(item => {
            const row = document.createElement("div");
            row.className = "burn-item";
            row.innerHTML = `
                <div class="item-left">
                    <span class="item-name"><i class="fa-solid fa-person-running text-secondary"></i> ${item.name}</span>
                    <span class="item-portion">${item.duration > 0 ? `${item.duration} 分鐘` : "手動 / 健康同步"}</span>
                </div>
                <div class="item-right">
                    <span class="item-kcal text-secondary">-${item.kcal} kcal</span>
                    <button class="btn-delete-item" onclick="deleteBurnItem('${item.id}')" title="刪除">
                        <i class="fa-regular fa-trash-can"></i>
                    </button>
                </div>
            `;
            burnListEl.appendChild(row);
        });
    }
}

function loadFoodDatabase() {
    const stored = localStorage.getItem("bitebalance_food_db");
    if (stored) {
        try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
                foodDatabase = parsed.map((item, i) => ({
                    ...item,
                    id: item.id || `db-migrated-${i}`
                }));
                return;
            }
        } catch (e) {
            // fallback to defaults
        }
    }
    foodDatabase = DEFAULT_FOOD_DATABASE.map(item => ({ ...item }));
}

function saveFoodDatabase() {
    localStorage.setItem("bitebalance_food_db", JSON.stringify(foodDatabase));
    if (!isPullingFromCloud) {
        pushToCloud("food_db", foodDatabase);
    }
}

// --- Cloud Sync Helpers (Vercel Serverless + Upstash Redis) ---
function sanitizeSyncIdClient(raw) {
    return String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
}

function loadSyncId() {
    syncId = sanitizeSyncIdClient(localStorage.getItem("bitebalance_sync_id") || "");
    updateSyncHeaderLabel(syncId ? "syncing" : "idle");
}

function updateSyncHeaderLabel(state) {
    const lbl = document.getElementById("sync-status-label");
    if (!lbl) return;
    if (state === "synced") lbl.textContent = "已同步";
    else if (state === "syncing") lbl.textContent = "同步中...";
    else if (state === "offline") lbl.textContent = "未連雲端";
    else lbl.textContent = "雲端同步";
}

async function pullFromCloud(showToastMsg) {
    if (!syncId) return;
    updateSyncHeaderLabel("syncing");
    try {
        const res = await fetch(`/api/sync?syncId=${encodeURIComponent(syncId)}&date=${encodeURIComponent(appState.currentDate)}`);
        const json = await res.json();
        if (!res.ok || !json.configured) {
            updateSyncHeaderLabel("offline");
            if (showToastMsg) {
                document.getElementById("sync-modal-status").textContent = "尚未在 Vercel 連接 Upstash Redis 資料庫（目前僅存本機）";
                triggerToast("尚未連接雲端資料庫，請先在 Vercel 綁定 Redis");
            }
            return;
        }

        isPullingFromCloud = true;
        if (json.profile) {
            userProfile = { ...DEFAULT_PROFILE, ...json.profile };
            localStorage.setItem("bitebalance_profile", JSON.stringify(userProfile));
            TARGETS.calories = calculateTargetCalories(userProfile);
        }
        if (Array.isArray(json.foodDatabase)) {
            foodDatabase = json.foodDatabase;
            localStorage.setItem("bitebalance_food_db", JSON.stringify(foodDatabase));
        }
        if (json.reminderSettings) {
            reminderSettings = { ...reminderSettings, ...json.reminderSettings };
            localStorage.setItem("bitebalance_reminder", JSON.stringify(reminderSettings));
            document.getElementById("burn-goal-input").value = reminderSettings.burnGoal;
            document.getElementById("reminder-interval").value = String(reminderSettings.intervalMinutes);
        }
        if (json.dayLog) {
            appState = {
                ...json.dayLog,
                currentDate: appState.currentDate,
                meals: json.dayLog.meals || { breakfast: [], lunch: [], dinner: [], snack: [] },
                burns: Array.isArray(json.dayLog.burns) ? json.dayLog.burns : [],
                water: json.dayLog.water || 0
            };
            localStorage.setItem(`bitebalance_log_${appState.currentDate}`, JSON.stringify(appState));
        }
        isPullingFromCloud = false;

        updateExercisePreview();
        updateUI();
        updateSyncHeaderLabel("synced");
        if (showToastMsg) {
            document.getElementById("sync-modal-status").textContent = `已成功從雲端同步代碼：${syncId}`;
            triggerToast("已從雲端同步最新資料");
        }
    } catch (e) {
        isPullingFromCloud = false;
        updateSyncHeaderLabel("offline");
        if (showToastMsg) {
            triggerToast("無法連線雲端同步服務");
        }
    }
}

async function pushToCloud(type, data, date) {
    if (!syncId) return;
    try {
        const res = await fetch("/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ syncId, type, date, data })
        });
        if (res.ok) {
            updateSyncHeaderLabel("synced");
        } else {
            updateSyncHeaderLabel("offline");
        }
    } catch (e) {
        updateSyncHeaderLabel("offline");
    }
}

async function pushFullLocalToCloud() {
    if (!syncId) return;
    updateSyncHeaderLabel("syncing");
    try {
        const res = await fetch("/api/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                syncId,
                type: "full_push",
                date: appState.currentDate,
                data: {
                    profile: userProfile,
                    foodDatabase,
                    reminderSettings,
                    dayLog: appState
                }
            })
        });
        const json = await res.json();
        if (!res.ok || !json.configured) {
            updateSyncHeaderLabel("offline");
            document.getElementById("sync-modal-status").textContent = "尚未在 Vercel 連接 Upstash Redis 資料庫";
            triggerToast("尚未連接雲端資料庫");
            return;
        }
        updateSyncHeaderLabel("synced");
        document.getElementById("sync-modal-status").textContent = `已將本機資料上傳至雲端代碼：${syncId}`;
        triggerToast("已將本機資料上傳至雲端");
    } catch (e) {
        updateSyncHeaderLabel("offline");
        triggerToast("上傳雲端失敗");
    }
}

function openFoodDbEditor(foodItem) {
    const form = document.getElementById("food-db-editor-form");
    const titleEl = document.getElementById("db-editor-title");
    if (foodItem) {
        editingDbFoodId = foodItem.id;
        titleEl.innerHTML = `<i class="fa-solid fa-pen-to-square text-primary"></i> 編輯常見食物`;
        document.getElementById("db-food-name").value = foodItem.name;
        document.getElementById("db-food-category").value = foodItem.category || "自訂";
        document.getElementById("db-food-kcal").value = foodItem.kcal;
        document.getElementById("db-food-weight").value = foodItem.weight || 100;
        document.getElementById("db-food-carb").value = foodItem.carb || 0;
        document.getElementById("db-food-protein").value = foodItem.protein || 0;
        document.getElementById("db-food-fat").value = foodItem.fat || 0;
    } else {
        editingDbFoodId = null;
        titleEl.innerHTML = `<i class="fa-solid fa-plus text-primary"></i> 新增常見食物`;
        form.reset();
        document.getElementById("db-food-weight").value = 100;
        document.getElementById("db-food-carb").value = 0;
        document.getElementById("db-food-protein").value = 0;
        document.getElementById("db-food-fat").value = 0;
    }
    form.classList.remove("hidden");
    document.getElementById("db-food-name").focus();
}

function deleteDbFoodItem(foodId) {
    foodDatabase = foodDatabase.filter(item => item.id !== foodId);
    saveFoodDatabase();
    filterQuickFoods(document.getElementById("food-search-input").value);
    triggerToast("已從食物庫移除");
}

// Quick log list filtering
function filterQuickFoods(query) {
    const listContainer = document.getElementById("quick-food-items");
    listContainer.innerHTML = "";
    
    const filtered = foodDatabase.filter(item => 
        item.name.toLowerCase().includes(query.toLowerCase())
    );

    if (filtered.length === 0) {
        listContainer.innerHTML = `<div class="empty-meal-text">找不到「${query}」相關食物，可點擊上方「新增食物庫」自行建立</div>`;
        return;
    }

    filtered.forEach(food => {
        const card = document.createElement("div");
        card.className = "quick-food-card";
        card.innerHTML = `
            <div class="quick-food-info">
                <span class="quick-food-name">${food.name}</span>
                <span class="quick-food-desc">${food.category} | ${food.weight}g | 碳 ${food.carb}g / 蛋 ${food.protein}g / 脂 ${food.fat}g</span>
            </div>
            <div class="quick-food-actions">
                <span class="quick-food-kcal">${food.kcal} kcal</span>
                <button type="button" class="db-icon-btn db-edit-btn" title="編輯食物">
                    <i class="fa-solid fa-pen"></i>
                </button>
                <button type="button" class="db-icon-btn db-del-btn" title="刪除食物">
                    <i class="fa-regular fa-trash-can"></i>
                </button>
                <i class="fa-solid fa-circle-plus text-primary"></i>
            </div>
        `;
        
        card.querySelector(".db-edit-btn").addEventListener("click", (e) => {
            e.stopPropagation();
            openFoodDbEditor(food);
        });

        card.querySelector(".db-del-btn").addEventListener("click", (e) => {
            e.stopPropagation();
            deleteDbFoodItem(food.id);
        });

        card.addEventListener("click", () => {
            addFoodItem(appState.activeQuickAddCategory, food);
            document.getElementById("manual-log-modal").classList.add("hidden");
        });

        listContainer.appendChild(card);
    });
}

// Render initial water cups icons based on body weight goal
function renderWaterCups() {
    const container = document.getElementById("water-cups-container");
    container.innerHTML = "";
    const { cups } = calculateWaterGoal(userProfile);

    // Each cup represents 250ml
    for (let i = 1; i <= cups; i++) {
        const cup = document.createElement("i");
        cup.className = "fa-solid fa-glass-water cup-icon";
        cup.dataset.cupNum = i;
        cup.title = `${i * 250} ml`;
        cup.addEventListener("click", () => {
            setWaterCups(i);
        });
        container.appendChild(cup);
    }
}

function setWaterCups(count) {
    const cupVolume = 250; // ml per cup
    const nextWater = count * cupVolume;
    appState.water = appState.water === nextWater ? (count - 1) * cupVolume : nextWater;
    saveStateToStorage();
    updateUI();
}

function updateWaterCupVisuals() {
    const cups = document.querySelectorAll(".cup-icon");
    const activeCups = appState.water / 250;
    
    cups.forEach((cup, idx) => {
        if (idx < activeCups) {
            cup.classList.add("filled");
        } else {
            cup.classList.remove("filled");
        }
    });
}

// Toast notification helper
function triggerToast(message) {
    // Create toast dynamically
    const toast = document.createElement("div");
    toast.style.position = "fixed";
    toast.style.bottom = "24px";
    toast.style.left = "50%";
    toast.style.transform = "translateX(-50%) translateY(20px)";
    toast.style.background = "var(--text-color)";
    toast.style.color = "var(--bg-color)";
    toast.style.padding = "10px 24px";
    toast.style.borderRadius = "var(--radius-full)";
    toast.style.fontSize = "0.9rem";
    toast.style.fontWeight = "600";
    toast.style.boxShadow = "0 8px 30px rgba(0, 0, 0, 0.2)";
    toast.style.zIndex = "2000";
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.3s, transform 0.3s";
    toast.textContent = message;

    document.body.appendChild(toast);

    // Fade in
    setTimeout(() => {
        toast.style.opacity = "1";
        toast.style.transform = "translateX(-50%) translateY(0)";
    }, 10);

    // Fade out and remove
    setTimeout(() => {
        toast.style.opacity = "0";
        toast.style.transform = "translateX(-50%) translateY(20px)";
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 2500);
}

// --- 6. Custom Canvas Weekly Trend Chart ---
function drawTrendChart() {
    const canvas = document.getElementById("weeklyTrendChart");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    
    // Clear canvas
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const isDark = document.body.classList.contains("dark-mode");
    
    // Design tokens for chart
    const primaryColor = "#10b981"; // Emerald
    const secondaryColor = "#f97316"; // Coral
    const textColor = isDark ? "#9ca3af" : "#64748b";
    const gridColor = isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(15, 23, 42, 0.05)";
    
    // Data (Mock calories for Mon-Sun)
    const data = [1950, 2200, 1850, 1920, 1780, 2100, 1650];
    const target = TARGETS.calories;
    const days = ["一", "二", "三", "四", "五", "六", "日"];
    
    // Layout parameters
    const paddingLeft = 40;
    const paddingRight = 10;
    const paddingTop = 20;
    const paddingBottom = 20;
    const width = canvas.width - paddingLeft - paddingRight;
    const height = canvas.height - paddingTop - paddingBottom;
    
    // Draw Y grid lines and labels (0 to 2500, intervals of 500)
    ctx.font = "10px Inter, sans-serif";
    ctx.fillStyle = textColor;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    
    const yMin = 0;
    const yMax = 2500;
    
    for (let i = 0; i <= 5; i++) {
        const val = yMin + i * 500;
        const y = paddingTop + height - (val / yMax) * height;
        
        // Draw grid line
        ctx.beginPath();
        ctx.moveTo(paddingLeft, y);
        ctx.lineTo(paddingLeft + width, y);
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.stroke();
        
        // Draw label
        ctx.fillText(val, paddingLeft - 8, y);
    }
    
    // Draw X labels and bars
    const barWidth = 14;
    const gap = (width - barWidth * data.length) / (data.length - 1);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    
    data.forEach((val, index) => {
        const x = paddingLeft + index * (barWidth + gap) + barWidth / 2;
        const y = paddingTop + height - (val / yMax) * height;
        const barHeight = (val / yMax) * height;
        
        // Draw bars with nice gradient
        const gradient = ctx.createLinearGradient(x - barWidth/2, y, x - barWidth/2, paddingTop + height);
        if (val > target) {
            // Exceeding target (accent colors)
            gradient.addColorStop(0, secondaryColor);
            gradient.addColorStop(1, "rgba(249, 115, 22, 0.2)");
        } else {
            // Under target (healthy green)
            gradient.addColorStop(0, primaryColor);
            gradient.addColorStop(1, "rgba(16, 185, 129, 0.2)");
        }
        
        // Rounded bar logic
        ctx.fillStyle = gradient;
        drawRoundedRect(ctx, x - barWidth / 2, y, barWidth, barHeight, 4);
        
        // Draw X Label (Day name)
        ctx.fillStyle = textColor;
        ctx.fillText(days[index], x, paddingTop + height + 6);
    });
    
    // Draw Target Limit Line (2000 kcal)
    const targetY = paddingTop + height - (target / yMax) * height;
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.moveTo(paddingLeft, targetY);
    ctx.lineTo(paddingLeft + width, targetY);
    ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.3)" : "rgba(0, 0, 0, 0.3)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]); // Reset
    
    // Target line label
    ctx.font = "bold 9px Outfit, sans-serif";
    ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.5)" : "rgba(0, 0, 0, 0.5)";
    ctx.textAlign = "left";
    ctx.fillText(`目標 ${TARGETS.calories} kcal`, paddingLeft + 4, targetY - 10);
}

// Helper to draw rounded corners on canvas bars
function drawRoundedRect(ctx, x, y, width, height, radius) {
    if (height < radius) radius = height; // Cap radius
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
}

// --- 7. Simulated AI Analysis Decision Tree (Filename-based) ---
function generateScanResult(source, filename) {
    if (source === "camera") {
        return {
            name: "特製酪梨烤雞胸肉沙拉",
            kcal: 432,
            weight: 420,
            carb: 35.0,
            protein: 32.0,
            fat: 18.0,
            composition: [
                "🥑 熟酪梨: 80g (128 kcal)",
                "🍗 烤雞胸肉: 120g (198 kcal)",
                "🍠 烤地瓜塊: 100g (86 kcal)",
                "🥗 綜合生菜與番茄: 120g (20 kcal)"
            ]
        };
    }

    const nameLower = (filename || "").toLowerCase();
    let foodName = "健康平衡餐";
    let kcal = 385;
    let weight = 380;
    let carb = 42;
    let protein = 24;
    let fat = 13;
    let composition = [];

    if (nameLower.includes("salad") || nameLower.includes("沙拉")) {
        foodName = "什錦高纖蔬菜沙拉";
        kcal = 245;
        weight = 320;
        carb = 16.0;
        protein = 8.5;
        fat = 16.0;
        composition = [
            "🥬 綜合生菜與高麗菜絲: 200g (30 kcal)",
            "🥑 酪梨切丁: 50g (80 kcal)",
            "🥚 水煮蛋: 50g (75 kcal)",
            "🍋 特調油醋醬: 20g (60 kcal)"
        ];
    } else if (nameLower.includes("chicken") || nameLower.includes("雞")) {
        foodName = "香煎嫩雞胸肉排";
        kcal = 310;
        weight = 180;
        carb = 4.0;
        protein = 42.0;
        fat = 14.0;
        composition = [
            "🍗 鮮嫩雞胸肉: 150g (248 kcal)",
            "🥑 溫和植物油: 10g (62 kcal)"
        ];
    } else if (nameLower.includes("steak") || nameLower.includes("牛") || nameLower.includes("beef")) {
        foodName = "經典香煎沙朗牛排";
        kcal = 540;
        weight = 220;
        carb = 0.0;
        protein = 46.0;
        fat = 40.0;
        composition = [
            "🥩 沙朗牛排: 200g (480 kcal)",
            "🧄 奶油與蒜片: 20g (60 kcal)"
        ];
    } else if (nameLower.includes("egg") || nameLower.includes("蛋")) {
        foodName = "金黃雙蛋煎蛋捲";
        kcal = 185;
        weight = 120;
        carb = 1.8;
        protein = 13.5;
        fat = 13.8;
        composition = [
            "🥚 新鮮雞蛋: 2顆 (140 kcal)",
            "🧈 奶油少許: 5g (45 kcal)"
        ];
    } else if (nameLower.includes("bento") || nameLower.includes("飯") || nameLower.includes("rice")) {
        foodName = "烤鯖魚日式便當";
        kcal = 680;
        weight = 420;
        carb = 85.0;
        protein = 28.0;
        fat = 25.0;
        composition = [
            "🍚 越光米飯: 200g (280 kcal)",
            "🐟 烤鯖魚排: 100g (310 kcal)",
            "🥦 炒時蔬與漬物: 120g (90 kcal)"
        ];
    } else if (nameLower.includes("bread") || nameLower.includes("麵包") || nameLower.includes("toast") || nameLower.includes("吐司")) {
        foodName = "全麥起司吐司";
        kcal = 285;
        weight = 110;
        carb = 36.0;
        protein = 12.0;
        fat = 10.5;
        composition = [
            "🍞 全麥吐司: 2片 (150 kcal)",
            "🧀 切達起司片: 1片 (75 kcal)",
            "🧈 抹醬抹面: 10g (60 kcal)"
        ];
    } else if (nameLower.includes("banana") || nameLower.includes("香蕉") || nameLower.includes("apple") || nameLower.includes("蘋果") || nameLower.includes("fruit") || nameLower.includes("水果")) {
        foodName = "高纖什錦水果杯";
        kcal = 120;
        weight = 150;
        carb = 28.0;
        protein = 1.5;
        fat = 0.4;
        composition = [
            "🍌 新鮮香蕉: 80g (72 kcal)",
            "🍎 脆甜蘋果: 70g (48 kcal)"
        ];
    } else {
        // Dynamic generic randomized result for smart feeling
        const cleanName = filename.replace(/\.[^/.]+$/, "").substring(0, 12) || "上傳餐點";
        foodName = `AI 偵測：${cleanName}`;
        
        kcal = Math.floor(Math.random() * 300) + 300; // 300 - 600 kcal
        weight = Math.floor(kcal * 0.8) + Math.floor(Math.random() * 60) + 40;
        
        const pRatio = 0.2 + Math.random() * 0.08;
        const fRatio = 0.2 + Math.random() * 0.08;
        const cRatio = 1.0 - pRatio - fRatio;
        
        protein = parseFloat(((kcal * pRatio) / 4).toFixed(1));
        fat = parseFloat(((kcal * fRatio) / 9).toFixed(1));
        carb = parseFloat(((kcal * cRatio) / 4).toFixed(1));
        
        composition = [
            `🌾 碳水化合物占比: ~${(carb * 4 / kcal * 100).toFixed(0)}% (${carb}g)`,
            `🥩 蛋白質占比: ~${(protein * 4 / kcal * 100).toFixed(0)}% (${protein}g)`,
            `🥑 脂質健康油脂: ~${(fat * 9 / kcal * 100).toFixed(0)}% (${fat}g)`
        ];
    }

    return {
        name: foodName,
        kcal: kcal,
        weight: weight,
        carb: carb,
        protein: protein,
        fat: fat,
        composition: composition
    };
}
