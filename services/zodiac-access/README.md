# 十二岁兽授权服务

这个目录提供可独立部署的授权服务代码。三维形象、动作图集、模型源文件、密钥和激活码均不在这里。服务只听取 127.0.0.1 上的请求，外层由下载站的 HTTPS 反向代理接入。管理员命令仅在服务器本机运行。

## 首次部署

目标环境为 Python 3.10、SQLite、python3-cryptography 和 systemd。Ubuntu 22.04 的发行版 Python 包可提供 Ed25519 接口。用下面的命令在代码目录做本地测试。测试只用临时状态、临时密钥和回环端口。有 Node.js 时还会测试与 Electron 客户端使用的 Node.js 签名接口互通。

```sh
python3 -B -m unittest -v test_access
```

首次部署用单独的系统用户。状态目录须为空，服务运行用户有独占访问权。已经初始化过的机器不要再次运行 init，使用 public-key 可随时导出相同的公钥。

```sh
sudo useradd --system --home-dir /var/lib/feimo-zodiac --shell /usr/sbin/nologin feimo-zodiac
sudo install -d -o root -g root -m 0755 /opt/feimo-zodiac
sudo install -m 0644 access.py /opt/feimo-zodiac/access.py
sudo install -d -o feimo-zodiac -g feimo-zodiac -m 0700 /var/lib/feimo-zodiac
sudo install -d -o root -g feimo-zodiac -m 0750 /srv/feimo-zodiac/assets
sudo -u feimo-zodiac /usr/bin/python3 -I -B /opt/feimo-zodiac/access.py init
sudo install -m 0644 feimo-zodiac.service /etc/systemd/system/feimo-zodiac.service
sudo systemctl daemon-reload
sudo systemctl enable --now feimo-zodiac
```

将 `nginx-location.conf` 包含到现有 HTTPS 站点的 server 块，检查 `nginx -t` 后平滑重载。不要对外开放后端端口，避免在网关、上游 CDN、错误追踪及调试工具里记录请求体、Authorization 或响应正文。Nginx 应覆盖 X-Real-IP，已有可信代理时在入口先恢复正确的客户端地址。

- `signing.key` 是仅驻留服务端的 Ed25519 签名私钥。客户端只内置 init 输出的公钥 PEM。
- `material.key` 是 32 字节二进制素材密钥。经受控通道仅交给受信任的打包工具，切勿放进仓库、安装包或公开网站。请勿将其转为明文输出到终端或日志。
- `licenses.sqlite3` 保存授权记录、经产品隔离的标识摘要、试用时间、已用请求随机数和激活码摘要。备份需保护整个状态目录。运行中使用 SQLite 一致性备份接口，或停服后连同 WAL 一起备份。数据库与两把密钥不可混用。服务缺文件时拒绝启动。
- 只在 `/srv/feimo-zodiac/assets/<12位小写十六进制版本摘要>/<id>.fmz` 放加密包。版本目录和文件由部署账号管理，服务账号只有读取权限。角色 ID 以 ASCII 字母或数字开头，可含点、短横和下划线。预告图与试看网页用另外的站点公开资源，不能映射到授权素材目录。
- 默认由 Python 分块读取文件并支持单段 Range、HEAD、If-Range。需要 Nginx 代传时才给服务增加 `--accel` 并为代理工作进程单独授予加密目录读权限。Nginx 内部路径必须保留 internal。

## 激活码管理

以服务用户运行命令。以下命令中 ID 是服务器返回的数字编号，ref 是某个席位的绑定编号。issue 与 release 的输出包含新码，仅在安全终端接收并妥善保存。请勿用真实激活码作命令行参数。

```sh
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py public-key
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py issue --seats 1 --count 1
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py list --limit 100
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py show ID
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py lookup
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py release ID --binding ref
sudo -u feimo-zodiac python3 -I -B /opt/feimo-zodiac/access.py revoke ID
```

lookup 从交互式终端隐蔽读取激活码。release 释放选中的席位并轮换激活码，其他活跃席位保留授权。省略 --binding 会释放该码的全部活跃席位。revoke 永久停用该码及其全部席位。服务端立即停止对应下载，已签名离线授权会在下一次在线检查或租期届满后失效。默认租期 24 小时，可用 serve 的 --lease 以秒调整。试用固定为 60 秒。

## 客户端协议

所有请求仅通过 HTTPS。POST `/feimo-api/zodiac/v1/{status,trial,activate}` 使用 JSON 请求体，不接受额外字段。客户端应在用户主动选择付费功能并了解授权信息后才发起请求。

| 字段 | 内容 |
| --- | --- |
| device | 本地持久保存的 Ed25519 密钥对的公开部分，32 字节原始公钥对应的 JWK.x |
| install | 客户端在本机对系统标识做产品域隔离后生成的 SHA-256 摘要，64 位小写十六进制。禁止上传原始系统标识 |
| ts | 当前 Unix 整秒，允许前后 120 秒偏差 |
| nonce | 每次请求生成新的 16 个随机字节并做无填充 base64url 编码 |
| code | 仅 activate 发送。按原始输入签名，服务端验证后忽略大小写、半角空格和连字符 |
| proof | 下述消息的 Ed25519 签名，无填充 base64url |

签名消息按 UTF-8 编码。action 是 status、trial 或 activate，不带路径。

```js
const request = ['feimo-zodiac-v1', action, device, String(ts), nonce, code || '', install].join('\n')
const proof = crypto.sign(null, Buffer.from(request), privateKey).toString('base64url')
```

成功返回 payload、signature 和可下载时的 ticket。payload 是原始 JSON 字节的无填充 base64url 编码。先用固定服务端公钥验签，再解析并校验 v、product、nonce、设备、系统摘要、时间、状态和有效期。

```js
const raw = Buffer.from(payload, 'base64url')
if (!crypto.verify(null, raw, pinnedPublicKey, Buffer.from(signature, 'base64url'))) {
  throw new Error('invalid receipt')
}
const claims = JSON.parse(raw.toString('utf8'))
```

| state | 行为 |
| --- | --- |
| unused | status 不计时。可在一小时内预取加密文件，无解密密钥 |
| trial | 首次 trial 从服务器当前时间开始，重试、轮询或重启不会续时。到达 trialEnd 时停止。回执含 key |
| active | 合法激活码解锁十二只。签名回执含 key，过期后向 status 续期 |
| expired | 无解密密钥与下载票据。客户端需输入激活码 |

回执还含 v=1、product=feimo-zodiac、device、install、iat、exp、trialEnd、nonce、binding 和用于客服核对的短摘要 hint。所有时间按 Unix 秒。优先使用 `Authorization: Bearer <ticket>` 向 `/feimo-api/zodiac/v1/assets/<版本>/<id>.fmz` 请求加密文件。票据不含解密密钥。状态改变后重新获取票据。客户端需认证加密包完整性，勿持久化明文素材或把密钥发送给网页。

错误使用非 2xx 和 error 字段。时钟偏差返回 clock_skew，签名失败返回 bad_proof，重复随机数返回 replay，重复席位返回 seat_limit，错误激活码返回 invalid_code，已撤销返回 revoked，其他许可已绑定返回 already_active。遇到 rate_limited 根据 Retry-After 退避。失败时不得回退为已激活。

## 限制

服务按安装摘要和设备密钥检查试用，重装后同一系统摘要不能重新试用。合法用户可凭原码重绑同一系统摘要，旧设备密钥失效且席位数不增加。客户端提交的系统摘要不具备硬件远程证明能力。已获得素材访问权限的客户端也可能保留解密结果。服务提供常规授权、试用和分发控制，素材权利范围以产品许可说明为准。

## 官方客户端联调

官方客户端只接受最长 86400 秒的授权回执。与此版本联调请使用默认租期或更短的有效租期。试用为每台设备整套共 60 秒，首次下载成功后主动请求开始，换角色时计时继续。

加群弹窗按需访问同一 HTTPS 站点的 /feimo-api/zodiac/group.png。将有权使用的群邀请 PNG 放在 /srv/feimo-zodiac/group.png，文件大小不超过 1 MiB，确保网络服务账户可读。示例配置返回 image/png、Content-Length 和 no-store，不使用重定向。替换前检查邀请是否有效，替换后通过公开地址核对文件摘要。邀请图不随仓库或安装包分发。
