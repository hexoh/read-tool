package com.readtool.app.ui.update

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.readtool.app.ui.Ink
import com.readtool.app.ui.Ink2
import com.readtool.app.ui.Ink3
import com.readtool.app.ui.LineC
import com.readtool.app.ui.Paper
import com.readtool.app.ui.Primary
import com.readtool.app.ui.PrimaryButton
import com.readtool.app.ui.TopBar
import com.readtool.app.update.ApkInstaller
import com.readtool.app.update.UpdateHub
import com.readtool.app.update.UpdateState
import com.readtool.app.update.formatSize
import com.readtool.app.update.plainNotes
import kotlin.math.roundToInt

/**
 * 更新全流程就三屏：介绍 →（首次）授权 → 下载等待。
 * 下载校验通过后直接拉起系统安装器，不再多要一次点击。
 */
@Composable
fun UpdateScreen(hub: UpdateHub, onBack: () -> Unit) {
    val state by hub.state
    val context = LocalContext.current
    var needPermission by remember { mutableStateOf(false) }

    // 从系统授权页回来：已授权就直接接着下，不用再点一次「现在更新」
    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        needPermission = false
        if (ApkInstaller.canInstall(context)) hub.start()
    }

    DisposableEffect(Unit) { onDispose { hub.settle() } }

    Column(Modifier.fillMaxSize()) {
        TopBar("更新", onBack)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
        ) {
            Spacer(Modifier.height(12.dp))
            when (val s = state) {
                is UpdateState.Available ->
                    if (needPermission) {
                        PermissionBlock(
                            onOpen = {
                                runCatching {
                                    permissionLauncher.launch(ApkInstaller.permissionIntent(context))
                                }
                            },
                            onSkip = { needPermission = false },
                        )
                    } else {
                        IntroBlock(s, onUpdate = {
                            if (ApkInstaller.canInstall(context)) hub.start() else needPermission = true
                        })
                    }

                is UpdateState.Downloading -> DownloadBlock(s)
                UpdateState.Installing -> InstallingBlock(onReopen = { hub.start() })
                is UpdateState.Failed -> FailedBlock(s, onRetry = { hub.retry() }, onBack = onBack)
                UpdateState.Checking -> Text("正在检查…", fontSize = 14.sp, color = Ink2)
                UpdateState.UpToDate -> Text("已经是最新版本了。", fontSize = 14.sp, color = Ink2)
                UpdateState.Idle -> Text("暂时没有可用的更新。", fontSize = 14.sp, color = Ink2)
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

@Composable
private fun IntroBlock(state: UpdateState.Available, onUpdate: () -> Unit) {
    val notes = plainNotes(state.info.notes)
    Text("新版本 ${state.info.version}", fontSize = 24.sp, color = Ink)
    Spacer(Modifier.height(6.dp))
    Text("约 ${formatSize(state.info.apkSize)}", fontSize = 12.sp, color = Ink3)
    if (notes.isNotBlank()) {
        Spacer(Modifier.height(16.dp))
        Column(
            Modifier.fillMaxWidth()
                .background(Paper, RoundedCornerShape(10.dp))
                .border(1.dp, LineC, RoundedCornerShape(10.dp))
                .padding(14.dp),
        ) {
            Text(notes, fontSize = 13.sp, color = Ink2, lineHeight = 22.sp)
        }
    }
    Spacer(Modifier.height(22.dp))
    PrimaryButton("现在更新", onUpdate, height = 56)
    Spacer(Modifier.height(12.dp))
    Text(
        "更新不会动你的生字本、历史记录和改过的读音。",
        fontSize = 11.sp, color = Ink3, lineHeight = 18.sp,
    )
}

@Composable
private fun PermissionBlock(onOpen: () -> Unit, onSkip: () -> Unit) {
    Text("还需要允许一次", fontSize = 22.sp, color = Ink)
    Spacer(Modifier.height(10.dp))
    Text(
        "手机第一次装更新，都要先允许「安装应用」。点下面的按钮，把「允许安装未知应用」打开，再返回就会自动开始。",
        fontSize = 13.sp, color = Ink2, lineHeight = 22.sp,
    )
    Spacer(Modifier.height(8.dp))
    Text("这一步只需要做一次。", fontSize = 12.sp, color = Ink3)
    Spacer(Modifier.height(22.dp))
    PrimaryButton("去打开", onOpen, height = 56)
    Spacer(Modifier.height(8.dp))
    TextButton(onClick = onSkip) { Text("先不更新", fontSize = 13.sp, color = Ink3) }
}

@Composable
private fun DownloadBlock(state: UpdateState.Downloading) {
    val fraction = if (state.total > 0) {
        (state.done.toFloat() / state.total).coerceIn(0f, 1f)
    } else 0f
    Text("正在下载…", fontSize = 22.sp, color = Ink)
    Spacer(Modifier.height(16.dp))
    Box(
        Modifier.fillMaxWidth().height(8.dp)
            .background(LineC, RoundedCornerShape(4.dp)),
    ) {
        Box(
            Modifier.fillMaxWidth(fraction).height(8.dp)
                .background(Primary, RoundedCornerShape(4.dp)),
        )
    }
    Spacer(Modifier.height(10.dp))
    Text(
        "${(fraction * 100).roundToInt()}% · ${formatSize(state.done)} / ${formatSize(state.total)}",
        fontSize = 13.sp, color = Ink2,
    )
    Spacer(Modifier.height(18.dp))
    Text(
        "可以切到别的应用，下载完会弹出一个安装窗口。",
        fontSize = 12.sp, color = Ink3, lineHeight = 20.sp,
    )
}

@Composable
private fun InstallingBlock(onReopen: () -> Unit) {
    Text("已经下载好了", fontSize = 22.sp, color = Ink)
    Spacer(Modifier.height(12.dp))
    Text(
        "接下来手机可能弹出一个窗口，点「安装」就行。装好后重新打开识字，就是新版本了。",
        fontSize = 13.sp, color = Ink2, lineHeight = 22.sp,
    )
    Spacer(Modifier.height(20.dp))
    TextButton(onClick = onReopen) { Text("没看到窗口，点这里重来", fontSize = 13.sp, color = Primary) }
}

@Composable
private fun FailedBlock(state: UpdateState.Failed, onRetry: () -> Unit, onBack: () -> Unit) {
    Text("没能更新", fontSize = 22.sp, color = Ink)
    Spacer(Modifier.height(10.dp))
    Text(state.error.text, fontSize = 14.sp, color = Color(0xFFA33333), lineHeight = 22.sp)
    if (state.canRetry) {
        Spacer(Modifier.height(22.dp))
        PrimaryButton("再试一次", onRetry, height = 56)
    }
    Spacer(Modifier.height(8.dp))
    TextButton(onClick = onBack) { Text("回首页", fontSize = 13.sp, color = Ink3) }
}
