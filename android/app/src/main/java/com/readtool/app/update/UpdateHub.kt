package com.readtool.app.update

import android.content.Context
import android.content.pm.PackageInstaller
import android.util.Log
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface UpdateState {
    data object Idle : UpdateState
    data object Checking : UpdateState
    data object UpToDate : UpdateState
    data class Available(val info: ReleaseInfo) : UpdateState
    data class Downloading(val done: Long, val total: Long) : UpdateState
    data object Installing : UpdateState
    data class Failed(val error: UpdateError, val canRetry: Boolean = true) : UpdateState
}

/**
 * 更新功能唯一的编排层：检查 → 下载 → 校验 → 安装 → 收结果。
 * 界面只读 [state]，不自己发请求，也不自己拼错误文案。
 */
class UpdateHub(context: Context) {

    private val app = context.applicationContext
    private val prefs = UpdatePrefs(app)
    private val checker = UpdateChecker(app, prefs)
    private val downloader = ApkDownloader(app)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _state = mutableStateOf<UpdateState>(UpdateState.Idle)
    val state: State<UpdateState> get() = _state

    /** 用户点过「以后再说」的 tag —— 首页卡片据此隐藏，但「关于」页仍会显示有新版本 */
    private val _dismissedTag = mutableStateOf(prefs.dismissedTag)
    val dismissedTag: State<String> get() = _dismissedTag

    private val _lastCheckText = mutableStateOf(prefs.lastCheckText())
    val lastCheckText: State<String> get() = _lastCheckText

    val localVersion: String = checker.localVersion()

    private var busy = false
    private var currentInfo: ReleaseInfo? = null

    init {
        InstallBus.handler = { status, message -> onInstallStatus(status, message) }
    }

    /** 冷启动调用：6h 内不重复请求；失败静默 */
    fun autoCheck() {
        if (busy || _state.value !is UpdateState.Idle) return
        scope.launch {
            busy = true
            val outcome = checker.check(force = false)
            onMain {
                busy = false
                _lastCheckText.value = prefs.lastCheckText()
                _state.value = when (outcome) {
                    is UpdateChecker.Outcome.New -> UpdateState.Available(outcome.info).also { currentInfo = outcome.info }
                    else -> UpdateState.Idle
                }
            }
        }
    }

    /** 用户主动点「检查更新」：忽略节流，结果一定看得见 */
    fun manualCheck() {
        if (busy) return
        scope.launch {
            busy = true
            onMain { _state.value = UpdateState.Checking }
            val outcome = checker.check(force = true)
            onMain {
                busy = false
                _lastCheckText.value = prefs.lastCheckText()
                _state.value = when (outcome) {
                    is UpdateChecker.Outcome.New ->
                        UpdateState.Available(outcome.info).also { currentInfo = outcome.info }
                    UpdateChecker.Outcome.UpToDate -> UpdateState.UpToDate
                    is UpdateChecker.Outcome.Failed -> UpdateState.Failed(outcome.error)
                    UpdateChecker.Outcome.Skipped -> UpdateState.Idle
                }
            }
        }
    }

    /** 下载 + 校验 + 拉起安装器。失败停下，不自动重试（重试要用户看见） */
    fun start() {
        val info = currentInfo ?: (_state.value as? UpdateState.Available)?.info ?: return
        if (busy) return
        scope.launch {
            busy = true
            var terminal: UpdateState = UpdateState.Failed(UpdateError.UNKNOWN)
            try {
                onMain { _state.value = UpdateState.Downloading(0, info.apkSize) }

                val result = downloader.download(info) { done, total ->
                    _state.value = UpdateState.Downloading(done, total)
                }
                terminal = when (result) {
                    is ApkDownloader.Result.Err -> UpdateState.Failed(result.error)
                    is ApkDownloader.Result.Ok -> {
                        if (!ApkInstaller.hasSameSigner(app, result.file)) {
                            result.file.delete()
                            UpdateState.Failed(UpdateError.SIGNER_MISMATCH, canRetry = false)
                        } else {
                            prefs.readyTag = info.tag
                            val error = ApkInstaller.install(app, result.file)
                            if (error == null) UpdateState.Installing else UpdateState.Failed(error)
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "start failed", e)
            } finally {
                busy = false
                _state.value = terminal
            }
        }
    }

    /** 失败后重试：回到可用状态再走一遍 */
    fun retry() {
        val info = currentInfo
        if (info == null) {
            manualCheck()
            return
        }
        _state.value = UpdateState.Available(info)
        start()
    }

    fun dismiss(info: ReleaseInfo) {
        prefs.dismissedTag = info.tag
        _dismissedTag.value = info.tag
    }

    /** 首页点「以后再说」：记住当前版本，之后不再主动弹，但「关于」页仍看得到 */
    fun dismissCurrent() {
        currentInfo?.let { dismiss(it) }
    }

    /** 离开更新页时把失败/下载态收回，避免回首页看到旧错误 */
    fun settle() {
        if (busy) return
        when (_state.value) {
            is UpdateState.Failed -> _state.value = currentInfo?.let { UpdateState.Available(it) } ?: UpdateState.Idle
            is UpdateState.Downloading, UpdateState.Installing -> Unit
            else -> Unit
        }
    }

    private fun onInstallStatus(status: Int, message: String) {
        // 系统还需要用户在自己界面点一次「安装」，不是失败
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) return
        val error = UpdateError.fromInstallerStatus(status)
        if (error == null) {
            prefs.readyTag = ""
            _state.value = UpdateState.Installing
        } else {
            _state.value = UpdateState.Failed(error)
        }
    }

    private fun onMain(block: () -> Unit) {
        scope.launch { withContext(Dispatchers.Main) { block() } }
    }

    private companion object {
        const val TAG = "UpdateHub"
    }
}

/** 58 MB —— 给用户看的体积，不显示字节数 */
fun formatSize(bytes: Long): String {
    if (bytes <= 0) return "0 MB"
    val mb = bytes / 1024.0 / 1024.0
    return if (mb >= 10) "${mb.toInt()} MB" else String.format("%.1f MB", mb)
}
