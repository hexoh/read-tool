package com.readtool.app.update

/**
 * 更新流程的失败原因。
 *
 * `code` 只进诊断信息（给开发者看），`text` 是给老人看的一句话。
 * 原则：一个原因 + 一个动作，绝不出现技术名词（见 docs/update-and-versioning.md §8）。
 */
enum class UpdateError(val code: String, val text: String) {
    NETWORK("net", "连不上更新服务，检查一下手机能不能上网"),
    RATE_LIMITED("rate", "更新服务今天太忙了，明天再试"),
    NOT_FOUND("404", "没有找到可下载的版本"),
    BAD_RESPONSE("json", "更新信息看不懂，稍后再试"),
    NO_APK("no_apk", "这个版本还没放安装包，稍后再试"),
    NO_SPACE("space", "手机空间不够，先清理一些再更新"),
    DOWNLOAD("download", "下载没下完，再试一次"),
    CHECKSUM("sha256", "下载的文件不完整，再试一次"),
    BAD_PACKAGE("parse", "下载的文件不是安装包，再试一次"),
    SIGNER_MISMATCH("signer", "这个安装包和手机上的版本对不上，先别装"),
    PERMISSION("perm", "需要先允许本应用安装更新"),
    INSTALL_CONFLICT("conflict", "手机上的版本和安装包签名不一致，要先卸载再装"),
    INSTALL_DOWNGRADE("downgrade", "这个安装包比手机上的还旧"),
    INSTALL_STORAGE("storage", "手机空间不够，系统没装上"),
    INSTALL_BLOCKED("blocked", "系统的安全设置挡住了这次安装"),
    INSTALL_FAILED("install", "系统没装上，稍后再试"),
    UNKNOWN("unknown", "出了点问题，稍后再试"),
    ;

    companion object {
        fun of(code: String?): UpdateError =
            entries.firstOrNull { it.code == code } ?: UNKNOWN

        /** PackageInstaller 的状态码 → 可读原因 */
        fun fromInstallerStatus(status: Int): UpdateError? = when (status) {
            android.content.pm.PackageInstaller.STATUS_SUCCESS -> null
            android.content.pm.PackageInstaller.STATUS_FAILURE_CONFLICT -> INSTALL_CONFLICT
            android.content.pm.PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> INSTALL_DOWNGRADE
            android.content.pm.PackageInstaller.STATUS_FAILURE_STORAGE -> INSTALL_STORAGE
            android.content.pm.PackageInstaller.STATUS_FAILURE_BLOCKED -> INSTALL_BLOCKED
            else -> INSTALL_FAILED
        }
    }
}
