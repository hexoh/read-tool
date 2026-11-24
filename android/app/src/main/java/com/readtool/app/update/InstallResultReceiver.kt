package com.readtool.app.update

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller

/** 安装结果从 BroadcastReceiver 回到 UpdateHub 的最小通道（进程内，单个 Hub 实例） */
object InstallBus {
    var handler: ((status: Int, message: String) -> Unit)? = null
}

class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            // 文档约定：这一步由我们拉起系统的安装确认界面
            @Suppress("DEPRECATION")
            val confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT) as? Intent
            if (confirm != null) {
                runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }
        InstallBus.handler?.invoke(status, message)
    }

    companion object {
        const val ACTION_INSTALL_RESULT = "com.readtool.app.action.INSTALL_RESULT"
    }
}
