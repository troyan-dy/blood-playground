# Blood Playground

Пустой пакет для [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26).
Для работы нужен Docker Desktop в режиме Linux-контейнеров (x86-64).

Из PowerShell в корне проекта выполните `.\blood.cmd check`.
При первом запуске скрипт скачает архив компилятора и соберёт образ с Clang 19.
Сборка проверяет SHA-256 архива. Кеш Blood хранится в отдельном томе Docker.

Пишите код в `main.blood`. После добавления функции `main` используйте
`.\blood.cmd run`, после добавления тестов — `.\blood.cmd test`.
Список команд доступен через `.\blood.cmd --help`.
