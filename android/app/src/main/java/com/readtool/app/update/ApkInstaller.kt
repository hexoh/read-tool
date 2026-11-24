package com.readtool.app.update

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * 拉起系统安装器，并在装之前确认「这个包确实是我们的包」。
 *
 * 用 PackageInstaller 而不是 ACTION_VIEW：前者能拿回结构化失败原因（空间/签名/降级/被拦截），
 * 后者基本只剩一个 ActivityNotFoundException，没法给用户一句有用的话。
 */
object ApkInstaller {

    private const val TAG = "UpdateInstall"
    private const val MIME_APK = "application/vnd.android.package-archive"

    /** 8.0+ 的「安装未知应用」是按应用授权的，不是系统总开关 */
    fun canInstall(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.packageManager.canRequestPackageInstalls()
        } else true

    /** 授权页的 Intent；ROM 没有这个页面时退到应用详情 */
    fun permissionIntent(context: Context): Intent {
        val pkg = Uri.parse("package:${context.packageName}")
        val primary = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkg)
        return if (context.packageManager.resolveActivity(primary, 0) != null) primary
        else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
    }

    fun openPermissionSettings(context: Context) {
        runCatching {
            context.startActivity(permissionIntent(context).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    /**
     * 下载包的签名证书是否与当前安装的本应用一致。
     * 这是自建分发里唯一真正防伪造的一道闸门 —— 伪造包过不了同签名。
     */
    fun hasSameSigner(context: Context, apk: File): Boolean {
        val ours = signerDigests(context, null)
        val theirs = signerDigests(context, apk.absolutePath)
        if (ours.isEmpty() || theirs.isEmpty()) return false
        return ours == theirs
    }

    /** @return null 表示已提交给系统（安装界面会自己弹出来），否则是失败原因 */
    fun install(context: Context, apk: File): UpdateError? = try {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(
            PackageInstaller.SessionParams.MODE_FULL_INSTALL
        ).apply { setAppPackageName(context.packageName) }
        val sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
            session.openWrite("base.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out, 64 * 1024) }
                session.fsync(out)
            }
            val callback = Intent(context, InstallResultReceiver::class.java).apply {
                action = InstallResultReceiver.ACTION_INSTALL_RESULT
            }
            val pending = PendingIntent.getBroadcast(
                context,
                sessionId,
                callback,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )
            session.commit(pending.intentSender)
        }
        null
    } catch (e: Exception) {
        Log.w(TAG, "install failed", e)
        UpdateError.INSTALL_FAILED
    }

    /** 兜底路径：PackageInstaller 被某些 ROM 挡住时，走系统「打开方式」安装 */
    fun launchSystemInstaller(context: Context, apk: File): Boolean = runCatching {
        val uri = androidx.core.content.FileProvider.getUriForFile(
            context, "${context.packageName}.fileprovider", apk
        )
        context.startActivity(
            Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, MIME_APK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        )
        true
    }.getOrDefault(false)

    private fun signerDigests(context: Context, apkPath: String?): Set<String> {
        val pm = context.packageManager
        val info: PackageInfo = try {
            if (apkPath == null) {
                pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            } else {
                pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES)
                    ?: return emptySet()
            }
        } catch (e: Exception) {
            Log.w(TAG, "read signatures failed", e)
            return emptySet()
        }
        val certs: Array<Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val si = info.signingInfo ?: return emptySet()
            if (si.hasMultipleSigners()) si.apkContentsSigners else si.signingCertificateHistory
        } else {
            @Suppress("DEPRECATION")
            info.signatures ?: return emptySet()
        }
        return certs.map { sha256(it.toByteArray()) }.toSet()
    }

    private fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
}
