package com.readtool.app.ui.update

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.readtool.app.ui.Ink
import com.readtool.app.ui.Ink2
import com.readtool.app.ui.Ink3
import com.readtool.app.ui.LineC
import com.readtool.app.ui.Primary

/** 首页要展示的更新摘要 —— 只给 UI 需要的东西，UI 不碰网络层 */
data class UpdatePrompt(
    val version: String,
    val sizeText: String,
    val summary: String,
)

/**
 * 首页的更新卡片：非模态、可忽略、不遮内容。
 * 老人的注意力只够处理「一句话 + 两个按钮」，所以这里不出现版本号格式、字节数、构建号。
 */
@Composable
fun UpdateCard(
    version: String,
    sizeText: String,
    summary: String,
    onStart: () -> Unit,
    onLater: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth()
            .background(Color.White, RoundedCornerShape(12.dp))
            .border(1.dp, LineC, RoundedCornerShape(12.dp))
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("有新版本", fontSize = 13.sp, color = Primary)
            Spacer(Modifier.width(8.dp))
            Text(version, fontSize = 13.sp, color = Ink)
        }
        if (summary.isNotBlank()) {
            Text(
                summary,
                fontSize = 12.sp,
                color = Ink2,
                lineHeight = 19.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        Text(
            "$sizeText，建议连 WiFi",
            fontSize = 11.sp,
            color = Ink3,
            modifier = Modifier.padding(top = 6.dp),
        )
        Row(
            Modifier.fillMaxWidth().padding(top = 12.dp).height(IntrinsicSize.Min),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.weight(1f).heightIn(min = 48.dp).fillMaxHeight()
                    .background(Primary, RoundedCornerShape(10.dp))
                    .clickable { onStart() }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("现在更新", fontSize = 15.sp, color = Color.White, textAlign = TextAlign.Center)
            }
            Box(
                Modifier.weight(1f).heightIn(min = 48.dp).fillMaxHeight()
                    .border(1.dp, LineC, RoundedCornerShape(10.dp))
                    .clickable { onLater() }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("以后再说", fontSize = 14.sp, color = Ink2, textAlign = TextAlign.Center)
            }
        }
    }
}
