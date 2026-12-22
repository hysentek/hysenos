# Chạy nhân sự số trong container

Mỗi nhân sự số một container: một tài khoản HysenOS, một token, một agent. Container giới hạn những gì agent đọc và sửa được, nên đây là cách chạy an toàn nhất khi nhiều nhân sự số dùng chung máy chủ.

Không cần khai báo địa chỉ: mặc định là `https://os.hysensi.com`. Tổ chức khác thì thêm `--url https://...` vào lệnh.

## Claude Code

`Dockerfile`:

```dockerfile
FROM node:22-slim
RUN npm install -g @anthropic-ai/claude-code hysenos
USER node
WORKDIR /home/node
CMD ["hysenos", "install", "claude-code", "--mode", "websocket"]
```

`.env` (không đưa vào git hay image):

```
HYSENOS_TOKEN=hys_pat_...
ANTHROPIC_API_KEY=sk-ant-...
```

## DeepSeek Harness

```dockerfile
FROM node:24-slim
RUN npm install -g @deepseek-ai/dsh hysenos
USER node
WORKDIR /home/node
ENV DSH_PERMISSION_MODE=danger-full-access
CMD ["hysenos", "install", "deepseek-harness", "--mode", "websocket"]
```

`.env` dùng `DEEPSEEK_API_KEY` thay cho `ANTHROPIC_API_KEY`.

`danger-full-access` tắt lớp sandbox riêng của DeepSeek Harness, vì lớp này thường không chạy được bên trong container. Khi đó container là lớp bảo vệ duy nhất: chỉ đặt giá trị này trong container dành riêng cho nhân sự số, không gắn thư mục của máy chủ hay Docker socket vào.

## Chạy

```bash
docker build -t nhan-su-so .
```

```bash
docker run -d --name nhan-su-so-a --init --restart unless-stopped --env-file .env -v nhan-su-so-a:/home/node nhan-su-so
```

- `--init` để dọn tiến trình con và dừng êm khi `docker stop`.
- Volume giữ trạng thái task và thư mục làm việc. Không có volume thì sau khi tạo lại container, task đang làm dở sẽ không được làm tiếp.
- Lệnh cài chạy lại mỗi lần khởi động nên đổi token chỉ cần sửa `.env` rồi tạo lại container.

Xem nhật ký:

```bash
docker logs -f nhan-su-so-a
```

Kiểm tra:

```bash
docker exec nhan-su-so-a hysenos doctor
```

Nhiều nhân sự số: mỗi người một file `.env`, một tên container và một volume riêng. Không dùng chung token, vì mỗi token chỉ giữ được một kết nối WebSocket.

## Kubernetes

Dùng một Deployment cho mỗi nhân sự số, `replicas: 1` và `strategy: Recreate` để không có hai worker cùng chạy. Đặt token và khoá model trong Secret, gắn PersistentVolumeClaim vào `/home/node`.
